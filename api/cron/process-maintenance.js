/* Daily recovery worker for the email outbox. Emails are normally sent immediately after the
   originating action; this worker retries the ones that failed transiently. */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createRoute } from '../_lib/http.js';
import { processEmailOutbox } from '../_lib/email.js';
import { errors } from '../../backend/src/server/economy/errors.mjs';

/* Constant-time comparison: hash both sides so the buffers are equal length
   (timingSafeEqual throws on a length mismatch) and no early exit leaks how
   much of the secret matched. */
function secretsMatch(a, b) {
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export function createProcessMaintenanceRoute(deps = {}) {
  return createRoute({
    method: 'GET',
    deps,
    route: async (req, ctx) => {
      const secret = String(process.env.CRON_SECRET || '').trim();
      const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      if (!secret || !secretsMatch(supplied, secret)) throw errors.forbidden('This scheduled operation is not authorised.');
      const db = ctx.getDb();
      const emails = await processEmailOutbox({ db, limit: 25 });
      return { status: 200, body: { ok: true, emails } };
    }
  });
}

export default createProcessMaintenanceRoute();
