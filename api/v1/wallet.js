/* GET /api/v1/wallet — the signed-in account's wallet. A seller whose application is not approved
   gets 403 MEMBER_NOT_ELIGIBLE until an administrator approves it. */

import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireCurrentLegalAcceptance } from '../_lib/auth.js';
import { getMemberWalletView } from '../../backend/src/server/economy/wallet-service.mjs';

export function createWalletRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      await requireCurrentLegalAcceptance(identity, { db: ctx.getDb() });
      const wallet = await getMemberWalletView({ db: ctx.getDb(), actorUid: identity.uid });
      return { status: 200, body: { wallet } };
    }
  });
}

export default createWalletRoute();
