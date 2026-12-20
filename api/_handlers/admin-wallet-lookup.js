/* GET /api/v1/admin/wallet-lookup?accountNumber=CODE — read-only administrator
   view of one member wallet (identity basics, eligibility, status, balance and
   recent postings). Admin only, rate limited. */

import { createRoute } from '../_lib/http.js';
import { authenticateRequest, requireAdmin } from '../_lib/auth.js';
import { errors } from '../../backend/src/server/economy/errors.mjs';
import { adminLookupWallet } from '../../backend/src/server/economy/wallet-service.mjs';

export function createAdminWalletLookupRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireAdmin(identity, { db });

      const raw = String(ctx.url.searchParams.get('accountNumber') || '').trim();
      if (!/^[A-Z][A-Z0-9]{7}$/i.test(raw)) {
        throw errors.validation('Enter a valid TASARA account number.', 'INVALID_ACCOUNT_NUMBER');
      }
      const result = await adminLookupWallet({ db, accountNumber: raw.toUpperCase() });
      return { status: 200, body: result };
    }
  });
}

export default createAdminWalletLookupRoute();
