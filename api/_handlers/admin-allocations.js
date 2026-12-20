/* POST /api/v1/admin-allocations — an administrator sends Omni from the treasury to any account.
   A memo is required so every allocation explains itself in the permanent record. */

import { createRoute, readJsonBody, requireIdempotencyKey } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { sendOmni } from '../../backend/src/server/economy/transfer-service.mjs';

export function createAdminAllocationsRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      assertNoForbiddenFields(body);

      const receipt = await sendOmni({
        db,
        actorUid: identity.uid,
        recipientAccountNumber: body.recipientAccountNumber,
        amountOmni: body.amountOmni,
        memo: body.memo,
        settlementReference: body.settlementReference,
        idempotencyKey: requireIdempotencyKey(req),
        adminOnly: true
      });
      return { status: 200, body: { receipt } };
    }
  });
}

export default createAdminAllocationsRoute();
