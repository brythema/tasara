/* POST /api/v1/transfers — send Omni from the signed-in account to any other eligible account
   (buyer, seller or administrator, in any direction). The sender comes from the verified token.
   The Idempotency-Key header (a UUID the browser makes per transfer) stops a double-tap from sending twice. */

import { createRoute, readJsonBody, requireIdempotencyKey } from '../_lib/http.js';
import { authenticateRequest, requireCurrentLegalAcceptance } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { sendOmni } from '../../backend/src/server/economy/transfer-service.mjs';

export function createTransfersRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      await requireCurrentLegalAcceptance(identity, { db: ctx.getDb() });
      const body = await readJsonBody(req);
      assertNoForbiddenFields(body);

      const receipt = await sendOmni({
        db: ctx.getDb(),
        actorUid: identity.uid,
        recipientAccountNumber: body.recipientAccountNumber,
        amountOmni: body.amountOmni,
        memo: body.memo,
        idempotencyKey: requireIdempotencyKey(req)
      });
      return { status: 200, body: { receipt } };
    }
  });
}

export default createTransfersRoute();
