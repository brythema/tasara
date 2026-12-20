/* GET /api/v1/admin-supply — total supply, treasury and circulation (admin only). */

import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { getAdminSupplySummary } from '../../backend/src/server/economy/wallet-service.mjs';

export function createAdminSupplyRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const summary = await getAdminSupplySummary({ db });
      return { status: 200, body: { supply: summary } };
    }
  });
}

export default createAdminSupplyRoute();
