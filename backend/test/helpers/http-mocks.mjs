import { Readable } from 'node:stream';

/* Builds a Node-style request/response pair for invoking a route handler
   directly. The request body is a real stream, so readJsonBody() runs unmodified. */
export function mockRequest({ method = 'POST', url = '/', body = null, token = 'test-token', headers = {} } = {}) {
  const payload = body === null ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Readable.from(payload);
  req.method = method;
  req.url = url;
  req.headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...headers };
  return req;
}

export function mockResponse() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end(value) { this.body = value; return this; }
  };
  return res;
}

/* A fake Firebase Admin `auth` whose tokens decode to caller-supplied claims. */
export function fakeAuth(claimsByToken) {
  const calls = [];
  return {
    calls,
    async verifyIdToken(token) {
      const claims = claimsByToken[token];
      if (!claims) throw new Error('invalid token');
      return claims;
    },
    async updateUser(uid, change) { calls.push(['updateUser', uid, change]); },
    async revokeRefreshTokens(uid) { calls.push(['revokeRefreshTokens', uid]); }
  };
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

/* An administrator signed in with email and password, with a session that is
   hours old. This must be enough. */
export const adminClaims = uid => ({
  sub: uid,
  admin: true,
  email_verified: true,
  auth_time: nowSeconds() - 6 * 3600
});
