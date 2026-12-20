/* Shared HTTP plumbing for the /api/v1 wallet routes: method checks, JSON
   body parsing, request IDs, the standard error shape and the no-store cache
   policy for financial responses (guide sections 8.8, 14.3).

   Handlers are built by createRoute(deps) so tests can inject emulator-backed
   auth/db; Vercel uses the default export (deps omitted). */

import { randomUUID } from 'node:crypto';
import { AppError, errors } from '../../backend/src/server/economy/errors.mjs';

const MAX_BODY_BYTES = 64 * 1024;

export function newRequestId() {
  return randomUUID();
}

export function sendJson(res, status, body, { requestId, noStore = true } = {}) {
  if (noStore) res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (requestId) res.setHeader('X-Request-Id', requestId);
  res.status(status).json(body);
}

export function requireMethod(req, allowed) {
  if (!allowed.includes(req.method)) {
    const error = new AppError('METHOD_NOT_ALLOWED', 'This endpoint does not accept that HTTP method.');
    error.allow = allowed.join(', ');
    throw error;
  }
}

/* Reads and parses the JSON body. An empty body parses to {} for endpoints
   that take no fields; malformed JSON is a 400, not a 500. */
export function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(errors.validation('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(errors.validation('Request body must be a JSON object.'));
        }
        resolve(parsed);
      } catch {
        reject(errors.validation('Request body is not valid JSON.'));
      }
    });
    req.on('error', () => reject(errors.validation('The request body could not be read.')));
  });
}

export function requireIdempotencyKey(req) {
  const raw = req.headers['idempotency-key'];
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key) {
    throw errors.validation('An Idempotency-Key header (UUID) is required for this action.', 'INVALID_IDEMPOTENCY_KEY');
  }
  return key;
}

/* Wraps a handler with the standard error contract. Unknown failures log
   server-side with the request ID and return a generic 500. */
export function withErrorHandling(handler) {
  return async (req, res) => {
    const requestId = newRequestId();
    try {
      await handler(req, res, requestId);
    } catch (error) {
      const appError = errors.from(error);
      if (appError.status === 500 || appError.internal) {
        console.error(`[wallet-api ${requestId}]`, error && (error.stack || error.message || error));
      } else if (appError.status === 405 && appError.allow) {
        res.setHeader('Allow', appError.allow);
      }
      sendJson(res, appError.status, { error: { ...appError.toJSON(), requestId } }, { requestId });
    }
  };
}

/* Builds a route handler. `route(req, ctx)` returns { status, body } or
   throws; ctx carries requestId, auth and db for dependency injection. */
export function createRoute({ method, route, deps = {} }) {
  const handler = async (req, res, requestId) => {
    requireMethod(req, [method]);

    const getAuth = () => deps.auth || getAdminServices().auth;
    const getDb = () => deps.db || getAdminServices().db;

    const result = await route(req, {
      requestId,
      getAuth,
      getDb,
      url: new URL(req.url, 'http://localhost')
    });
    const status = (result && result.status) || 200;
    sendJson(res, status, (result && result.body) || { ok: true }, { requestId });
  };
  return withErrorHandling(handler);
}

/* Lazy Admin services: a cold function invocation resolves the default app
   only when the route actually needs it, so unrelated routes and injected
   test environments never trigger credential initialisation. */
import { getAdminServices } from '../../backend/src/server/firebase-admin.mjs';
