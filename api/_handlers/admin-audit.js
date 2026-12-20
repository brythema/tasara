/* GET /api/v1/admin-audit — paginated, read-only audit trail.
   Only a provisioned administrator can inspect it. */
import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { listAdminAuditEvents } from '../../backend/src/server/economy/audit-service.mjs';

export function createAdminAuditRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const limit = ctx.url.searchParams.get('limit');
      const cursor = ctx.url.searchParams.get('cursor') || null;
      const page = await listAdminAuditEvents({ db, limit, cursor });
      return { status: 200, body: page };
    }
  });
}

export default createAdminAuditRoute();
