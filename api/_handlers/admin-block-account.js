/* POST /api/v1/admin-block-account — block or unblock a buyer or seller account (admin only).
   Blocking freezes the wallet and switches off sign-in; nothing is deleted and unblocking restores it. */

import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { assertNoForbiddenFields } from '../../backend/src/server/economy/validation.mjs';
import { setAccountBlocked } from '../../backend/src/server/economy/account-status-service.mjs';

export function createAdminBlockAccountRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const body = await readJsonBody(req);
      assertNoForbiddenFields(body, ['uid']);

      const result = await setAccountBlocked({
        db,
        auth: ctx.getAuth(),
        actorUid: identity.uid,
        targetUid: body.uid,
        blocked: body.blocked,
        reason: body.reason
      });
      return { status: 200, body: { result } };
    }
  });
}

export default createAdminBlockAccountRoute();
