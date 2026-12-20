/* POST /api/v1/admin-increase-supply — an administrator adds Omni to the total supply. The new Omni
   lands in the treasury and is kept as a permanent SUPPLY record. */

import { createRoute, readJsonBody, requireIdempotencyKey } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { increaseSupply } from '../../backend/src/server/economy/supply-service.mjs';

export function createAdminIncreaseSupplyRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      assertNoForbiddenFields(body);

      const receipt = await increaseSupply({
        db,
        actorUid: identity.uid,
        amountOmni: body.amountOmni,
        reason: body.reason,
        idempotencyKey: requireIdempotencyKey(req)
      });
      return { status: 200, body: { receipt } };
    }
  });
}

export default createAdminIncreaseSupplyRoute();
