/* POST /api/v1/admin-seller-decision — privileged, audited Merchant Steward
   decision with a durable email notification outbox. */
import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { deliverEmailJob } from '../_lib/email.js';
import { errors } from '../../backend/src/server/economy/errors.mjs';

const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;

export function createAdminSellerDecisionRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      const allowed = new Set(['uid', 'status', 'reviewNote']);
      if (Object.keys(body).some(key => !allowed.has(key))) throw errors.validation('The request contains unsupported fields.');
      const uid = String(body.uid || '').trim();
      const status = String(body.status || '').trim();
      const reviewNote = typeof body.reviewNote === 'string' ? body.reviewNote.trim() : '';
      if (!UID_RE.test(uid)) throw errors.validation('A valid seller account is required.');
      if (!['approved', 'rejected'].includes(status)) throw errors.validation('Choose approve or reject.');
      if (reviewNote.length > 200) throw errors.validation('The review note must be 200 characters or fewer.');

      const sellerRef = db.collection('sellers').doc(uid);
      const userRef = db.collection('users').doc(uid);
      const jobRef = db.collection('emailOutbox').doc(`seller-decision-${randomUUID()}`);
      let target = null;

      await db.runTransaction(async tx => {
        const [sellerSnap, userSnap] = await Promise.all([tx.get(sellerRef), tx.get(userRef)]);
        if (!sellerSnap.exists || !userSnap.exists || userSnap.data().role !== 'seller') {
          throw errors.notFound('That Merchant Steward application could not be found.', 'MEMBER_NOT_FOUND');
        }
        const seller = sellerSnap.data();
        const user = userSnap.data();
        if (seller.status !== 'pending') {
          throw errors.conflict('This application is no longer awaiting a decision. Refresh the register before trying again.');
        }
        if (status === 'approved' && !/^https:\/\/[^\s]+\/seller-government-id\/[A-Za-z0-9_-]{6,128}\/government-id-\d+\.(?:pdf|jpg|jpeg|png|webp)$/.test(String(seller.governmentIdPath || ''))) {
          throw errors.conflict('This application has no government ID on file. Ask the applicant to upload one before approving.', 'KYC_DOCUMENT_REQUIRED');
        }
        const email = String(user.email || seller.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw errors.conflict('The applicant does not have a valid email address. Correct the account record before deciding this application.');
        }
        target = {
          name: String(user.name || seller.name || 'TASARA member'),
          businessName: String(seller.businessName || 'your business'),
          email
        };
        tx.update(sellerRef, {
          status,
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: identity.uid,
          reviewNote,
          updatedAt: FieldValue.serverTimestamp()
        });
        tx.create(jobRef, {
          template: 'seller_application_decision',
          to: email,
          templateData: {
            name: target.name,
            businessName: target.businessName,
            status,
            reviewNote
          },
          status: 'pending',
          attempts: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        });
        tx.create(db.collection('auditLogs').doc(), {
          action: status === 'approved' ? 'SELLER_APPLICATION_APPROVED' : 'SELLER_APPLICATION_REJECTED',
          actorUid: identity.uid,
          targetUid: uid,
          detail: `${status === 'approved' ? 'Approved' : 'Rejected'} Merchant Steward application for ${target.businessName}. ${reviewNote}`.slice(0, 500),
          createdAt: FieldValue.serverTimestamp()
        });
      });

      const emailResult = await deliverEmailJob({ db, jobRef });
      return {
        status: 200,
        body: {
          ok: true,
          status,
          emailStatus: emailResult.sent ? 'sent' : 'queued'
        }
      };
    }
  });
}

export default createAdminSellerDecisionRoute();
