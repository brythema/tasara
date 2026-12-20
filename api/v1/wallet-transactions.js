/* GET /api/v1/wallet-transactions — the signed-in account's own history, newest first. The wallet comes
   from the verified token; nothing the browser sends can point at someone else's records. */

import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireCurrentLegalAcceptance } from '../_lib/auth.js';
import { getMemberHistory, parseHistoryParams } from '../../backend/src/server/economy/wallet-service.mjs';

export function createWalletTransactionsRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      await requireCurrentLegalAcceptance(identity, { db: ctx.getDb() });
      const params = parseHistoryParams(ctx.url.searchParams);
      const history = await getMemberHistory({
        db: ctx.getDb(),
        actorUid: identity.uid,
        limit: params.limit,
        cursor: params.cursor
      });
      return { status: 200, body: history };
    }
  });
}

export default createWalletTransactionsRoute();
