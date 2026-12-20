/* GET /api/v1/admin-transactions — read-only, paginated system-wide
   transaction list (admin only). Cursor pagination from the last document
   snapshot; the browser cannot supply arbitrary query fields or collections. */

import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { listAdminTransactions } from '../../backend/src/server/economy/wallet-service.mjs';
import { HISTORY_DEFAULT_LIMIT, HISTORY_MAX_LIMIT } from '../../backend/src/server/economy/constants.mjs';

export function createAdminTransactionsRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      let limit = Number.parseInt(String(ctx.url.searchParams.get('limit') || ''), 10);
      if (!Number.isSafeInteger(limit) || limit <= 0) limit = HISTORY_DEFAULT_LIMIT;
      if (limit > HISTORY_MAX_LIMIT) limit = HISTORY_MAX_LIMIT;

      const cursor = ctx.url.searchParams.get('cursor') || null;
      const page = await listAdminTransactions({ db, limit, cursor });
      return { status: 200, body: page };
    }
  });
}

export default createAdminTransactionsRoute();
