/* POST /api/v1/accept-terms — records mandatory versioned legal acceptance
   for existing members using the authenticated Admin SDK. */
import { createRoute, readJsonBody } from '../_lib/http.js';
import { authenticateRequest } from '../_lib/auth.js';
import { enforceRateLimit } from '../_lib/rate-limit.js';
import { errors } from '../../backend/src/server/economy/errors.mjs';
import { recordLegalAcceptance } from '../../backend/src/server/legal-acceptance-service.mjs';

export function createAcceptTermsRoute(deps = {}) {
  return createRoute({
    method: 'POST',
    deps,
    route: async (req, ctx) => {
      const identity = await authenticateRequest(req, { auth: ctx.getAuth() });
      const db = ctx.getDb();
      await enforceRateLimit({ db, uid: identity.uid, action: 'legal-acceptance', limit: 5, windowMs: 60 * 60_000 });
      const input = await readJsonBody(req);
      // name/phone/address: required only where the profile has none on file (see legal-acceptance-service).
      const allowed = new Set(['termsAccepted', 'privacyAccepted', 'omniAcknowledged', 'ageConfirmed', 'dateOfBirth', 'name', 'phone', 'address']);
      if (Object.keys(input).some(key => !allowed.has(key))) {
        // A real AppError, so this is a 400 — a bare Error with .status/.code is
        // not recognised by the error mapper and surfaced as a 500.
        throw errors.validation('The request contains unsupported fields.');
      }
      const result = await recordLegalAcceptance({ db, uid: identity.uid, input });
      return { status: 200, body: { result } };
    }
  });
}

export default createAcceptTermsRoute();
