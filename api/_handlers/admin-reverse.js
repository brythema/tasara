/* POST /api/v1/admin-reverse — an administrator reverses one earlier transfer or allocation, as a new
   linked record. Each original can be reversed once. */

import { createRoute, readJsonBody, requireIdempotencyKey } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { reverseTransaction } from '../../backend/src/server/economy/reversal-service.mjs';

export function createAdminReverseRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      assertNoForbiddenFields(body, ['transactionId']);

      const receipt = await reverseTransaction({
        db,
        actorUid: identity.uid,
        originalTransactionId: body.transactionId,
        reason: body.reason,
        idempotencyKey: requireIdempotencyKey(req)
      });
      return { status: 200, body: { receipt } };
    }
  });
}

export default createAdminReverseRoute();
