import { del, put } from '@vercel/blob';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminServices } from '../backend/src/server/firebase-admin.mjs';
import {
  authenticateRequest,
  requireCurrentLegalAcceptance,
  documentOwnerUid,
  isAllowedBlobHost,
  applyDocumentResponseHeaders,
  sendAppError
} from './_lib/auth.js';
import { enforceRateLimit } from './_lib/rate-limit.js';
import { deliverEmailJob } from './_lib/email.js';
import { errors } from '../backend/src/server/economy/errors.mjs';

/* TASARA private Vercel Blob document store.
   Sellers upload the government ID to this endpoint; the function stores it
   in the PRIVATE "tasara-docs" Blob store (token from the
   BLOB_READ_WRITE_TOKEN project env) and reports the blob URL. That URL —
   which embeds the unguessable Firebase UID — is what Firestore's
   governmentIdPath now holds. Reading it always goes through api/tdoc-read.js
   (Admin-SDK-authenticated), so the document is never exposed to the open web.

   Replacing an ID is allowed in every state. The new upload puts the account back into review,
   and every earlier version is kept for administrators (sellers/{uid}/governmentIds).

   PRODUCTION hardening: the caller must present a valid Firebase ID token
   (Authorization header only; Admin SDK verification with revoked-session
   checks) whose UID matches the seller-document path, so the endpoint can
   never serve as an anonymous file sink.

   Upload cap is 4 MB: Vercel serverless function request bodies are capped at
   about 4.5 MB, and a scanned ID fits comfortably in 4 MB. The client
   (seller-documents.js) enforces the same cap before sending. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/* Only our own document paths may be written. This keeps the endpoint from
   becoming a general file sink. */
const SELLER_DOCUMENT_PATH = /^seller-government-id\/[A-Za-z0-9_-]{6,128}\/government-id-\d+\.(?:pdf|jpg|jpeg|png|webp)$/;

/* Content types are derived from the (validated) file extension, never from
   request headers — the header can be normalized away before the function
   sees it. The upload is only ever a seller document, so this is complete. */
const EXTENSION_CONTENT_TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

function readRawBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES + 512 * 1024) {
        reject(new Error('payload-too-large'));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

export function createTdocUploadHandler(deps = {}) {
  return async function handler(req, res) {
    applyDocumentResponseHeaders(res);
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    try {
      const { auth, db } = deps.services || getAdminServices();
      const claims = await authenticateRequest(req, { auth });
      await requireCurrentLegalAcceptance(claims, { db });
      await enforceRateLimit({ db, uid: claims.uid, action: 'seller-kyc-upload', limit: 5, windowMs: 60 * 60_000 });
      const path = new URL(req.url, 'http://localhost').searchParams.get('path') || '';
      if (!SELLER_DOCUMENT_PATH.test(path)) {
        res.status(400).json({ error: 'A valid seller document path is required.' });
        return;
      }
      if (!claims || claims.uid !== documentOwnerUid(path)) {
        res.status(claims ? 403 : 401).json({ error: 'Sign in as the document owner to upload it.' });
        return;
      }

      const [userSnapshot, sellerSnapshot] = await Promise.all([
        db.collection('users').doc(claims.uid).get(),
        db.collection('sellers').doc(claims.uid).get()
      ]);
      if (!userSnapshot.exists || userSnapshot.data().role !== 'seller' || !sellerSnapshot.exists) {
        throw errors.forbidden('Only an active seller account can upload a government ID.', 'SELLER_REQUIRED');
      }

      const body = await readRawBody(req);
      if (body.length === 0) {
        res.status(400).json({ error: 'The uploaded file is empty.' });
        return;
      }
      if (body.length > MAX_UPLOAD_BYTES) {
        res.status(413).json({ error: 'The file exceeds the 4 MB limit.' });
        return;
      }

      /* The extension is already validated by SELLER_DOCUMENT_PATH, so mapping
         it to a content type is safe and independent of the (unreliable)
         request Content-Type header, which Blob/undici bodies can override. */
      const extension = path.split('.').pop();
      const contentType = EXTENSION_CONTENT_TYPES[extension] || 'application/octet-stream';
      const signatureMatches = contentType === 'application/pdf'
        ? body.subarray(0, 5).toString('ascii') === '%PDF-'
        : contentType === 'image/jpeg'
          ? body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff
          : contentType === 'image/png'
            ? body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            : contentType === 'image/webp'
              ? body.length >= 12 && body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WEBP'
              : false;
      if (!signatureMatches) throw errors.validation('The file contents do not match the declared government-ID file type.');
      const blob = await put(path, body, {
        access: 'private',
        contentType,
        addRandomSuffix: false,
        allowOverwrite: false
      });
      if (!isAllowedBlobHost(new URL(blob.url))) {
        // A misconfigured store should never create a Firestore reference. Try
        // to remove the just-uploaded object and fail the request closed.
        try { await del(blob.url); } catch (_) { /* orphan can be cleaned by store review */ }
        throw errors.internal('The private Blob store host does not match BLOB_STORE_HOST.');
      }

      // Commit the private document pointer and the notification outbox item
      // together. The application-received email is only queued after the ID
      // has actually reached private storage and the seller record references it.
      const sellerRef = db.collection('sellers').doc(claims.uid);
      const userRef = db.collection('users').doc(claims.uid);
      const documentVersion = String(path.match(/government-id-(\d+)\./)?.[1] || Date.now());
      const jobRef = db.collection('emailOutbox').doc(`seller-application-${claims.uid}-${documentVersion}`);
      try {
        await db.runTransaction(async tx => {
          const [currentSeller, user, existingJob] = await Promise.all([
            tx.get(sellerRef), tx.get(userRef), tx.get(jobRef)
          ]);
          if (!currentSeller.exists || !user.exists || user.data().role !== 'seller') {
            throw errors.notFound('The seller application could not be found.', 'MEMBER_NOT_FOUND');
          }
          // Every upload is kept. The seller record points at the newest file (all the seller sees);
          // each version is also recorded immutably for administrators, who can open any of them.
          tx.create(sellerRef.collection('governmentIds').doc(documentVersion), {
            url: blob.url,
            name: path.split('/').pop(),
            type: contentType,
            uploadedAt: FieldValue.serverTimestamp()
          });
          tx.update(sellerRef, {
            governmentIdPath: blob.url,
            governmentIdName: path.split('/').pop(),
            governmentIdType: contentType,
            status: 'pending',
            updatedAt: FieldValue.serverTimestamp()
          });
          if (!existingJob.exists) {
            const recipient = String(user.data().email || currentSeller.data().email || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
              throw errors.conflict('A valid account email is required for the application notification.', 'EMAIL_RECIPIENT_INVALID');
            }
            tx.create(jobRef, {
              template: 'seller_application_received',
              to: recipient,
              templateData: {
                name: String(user.data().name || currentSeller.data().name || 'TASARA member'),
                businessName: String(currentSeller.data().businessName || 'your business')
              },
              status: 'pending',
              attempts: 0,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp()
            });
          }
        });
      } catch (error) {
        try { await del(blob.url); } catch (_) { /* queued store cleanup can handle an orphan */ }
        throw error;
      }
      const delivery = await deliverEmailJob({ db, jobRef });
      const emailStatus = delivery.sent ? 'sent' : 'queued';
      res.status(201).json({ path: blob.pathname, url: blob.url, emailStatus });
    } catch (error) {
      const requestId = Date.now().toString(36);
      console.error(`[tdoc-upload ${requestId}]`, error && (error.stack || error.message || error));
      sendAppError(res, error, { requestId });
    }
  };
}

export default createTdocUploadHandler();
