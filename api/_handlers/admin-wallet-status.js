/* POST /api/v1/admin-wallet-status — freeze or unfreeze a member wallet. Nothing moves; who, when and
   why land in the audit log. */

import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { setWalletStatus } from '../../backend/src/server/economy/wallet-service.mjs';

export function createAdminWalletStatusRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      // `status` is this endpoint's validated payload (active|frozen only);
      // everything else on the forbidden list stays rejected.
      assertNoForbiddenFields(body, ['status']);

      const result = await setWalletStatus({
        db,
        actorUid: identity.uid,
        accountNumber: body.accountNumber,
        status: body.status,
        reason: body.reason
      });
      return { status: 200, body: { result } };
    }
  });
}

export default createAdminWalletStatusRoute();
