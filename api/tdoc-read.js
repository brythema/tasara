/* Tasara: authenticated read path for seller documents.
   The "tasara-docs" store is PRIVATE, so a browser cannot fetch a blob URL
   directly. The admin dashboard therefore loads documents through this
   endpoint: it verifies the caller with the Firebase Admin SDK (revocation
   + admin claim + live users/{uid}.role === 'admin' record — the same gate
   as the /api/v1 routes), reads the blob with the SDK's token-authenticated
   get() and streams the bytes back.

   Tokens arrive ONLY via the Authorization header (the historical ?token=
   query fallback was removed — an ID token in a URL leaks into proxy logs,
   browser history and Referer headers; previews now fetch through the
   browser, see seller-documents.js).

   The requested URL must be pinned to our own private blob store host and
   match the exact seller-document path shape. */
import { get } from '@vercel/blob';
import { getAdminServices } from '../backend/src/server/firebase-admin.mjs';
import { enforceRateLimit } from './_lib/rate-limit.js';
import { FieldValue } from 'firebase-admin/firestore';
import { AUDIT_ACTION } from '../backend/src/server/economy/constants.mjs';
import {
  documentOwnerUid,
  requireAdminIdentity,
  isAllowedBlobHost,
  applyDocumentResponseHeaders,
  sendAppError
} from './_lib/auth.js';

/* Content types are derived from the (validated) file extension, never from
   the blob's stored header or the request — both can be normalised away. */
const EXTENSION_CONTENT_TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

function documentPathPattern() {
  return /^\/seller-government-id\/[A-Za-z0-9_-]{6,128}\/government-id-\d+\.(?:pdf|jpg|jpeg|png|webp)$/;
}

function isSellerDocumentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && !url.username && !url.password && !url.port && !url.search && !url.hash
      && isAllowedBlobHost(url)
      && documentPathPattern().test(url.pathname);
  } catch (_) {
    return false;
  }
}

export function createTdocReadHandler(deps = {}) {
  return async function handler(req, res) {
    applyDocumentResponseHeaders(res);
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    try {
      const { auth, db } = deps.services || getAdminServices();
      const identity = await requireAdminIdentity(req, { auth, db });
      await enforceRateLimit({ db, uid: identity.uid, action: 'seller-kyc-read', limit: 60, windowMs: 60_000 });

      const url = new URL(req.url, 'http://localhost').searchParams.get('url') || '';
      if (!isSellerDocumentUrl(url)) {
        res.status(400).json({ error: 'A valid seller document URL is required.' });
        return;
      }

      // Access to a government ID is itself a sensitive event: record who looked
      // at whose document BEFORE any bytes are released. Fail closed — if the
      // audit write cannot be made, the document is not served.
      await db.collection('auditLogs').add({
        action: AUDIT_ACTION.KYC_DOCUMENT_VIEWED,
        actorUid: identity.uid,
        targetUid: documentOwnerUid(url),
        detail: 'Administrator opened a seller government-ID document.',
        createdAt: FieldValue.serverTimestamp()
      });

      const result = await get(url, { access: 'private' });
      if (!result || result.statusCode !== 200) {
        res.status(404).json({ error: 'The document is not available.' });
        return;
      }

      const chunks = [];
      for await (const chunk of result.stream) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);

      const extension = new URL(url).pathname.split('.').pop();
      const contentType = EXTENSION_CONTENT_TYPES[extension] || 'application/octet-stream';

      res.status(200);
      applyDocumentResponseHeaders(res);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('Content-Disposition', 'inline');
      res.end(bytes);
    } catch (error) {
      const requestId = Date.now().toString(36);
      console.error(`[tdoc-read ${requestId}]`, error && (error.stack || error.message || error));
      sendAppError(res, error, { requestId });
    }
  };
}

export default createTdocReadHandler();
