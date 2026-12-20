/* POST /api/v1/register-account — server-authoritative buyer/seller profile
   creation. Firebase Auth is created by the client; this endpoint validates
   age + legal acknowledgement and atomically creates all Firestore identity
   and account-number records using the Admin SDK. */
import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest } from '../_lib/auth.js';
import { enforceRateLimit } from '../_lib/rate-limit.js';
import { createMemberRegistration } from '../../backend/src/server/registration-service.mjs';

export function createRegisterAccountRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await enforceRateLimit({ db, uid: identity.uid, action: 'register-account', limit: 5, windowMs: 60 * 60 * 1000 });
      const authRecord = await ctx.getAuth().getUser(identity.uid);
      const input = await readJsonBody(req);
      const result = await createMemberRegistration({ db, uid: identity.uid, authRecord, input });
      return { status: result.created ? 201 : 200, body: { result } };
    }
  });
}

export default createRegisterAccountRoute();
