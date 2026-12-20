/* POST /api/v1/seller-details — a seller edits their own details. Any real change returns the
   account to pending until an administrator approves it again. */

import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest, requireCurrentLegalAcceptance } from '../_lib/auth.js';
import { enforceRateLimit } from '../_lib/rate-limit.js';
import { updateSellerDetails } from '../../backend/src/server/seller-details-service.mjs';

export function createSellerDetailsRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await requireCurrentLegalAcceptance(identity, { db });
      await enforceRateLimit({ db, uid: identity.uid, action: 'seller-details', limit: 10, windowMs: 60_000 });

      const result = await updateSellerDetails({ db, uid: identity.uid, input: await readJsonBody(req) });
      return { status: 200, body: { result } };
    }
  });
}

export default createSellerDetailsRoute();
