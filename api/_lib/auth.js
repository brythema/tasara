/* Shared server-side auth for ALL API endpoints (the /api/v1 wallet routes
   and the tdoc document routes).

   Every token is verified with the Firebase Admin SDK
   (auth.verifyIdToken(token, true)): RS256 signature, issuer/audience,
   expiry, REVOKED-SESSION check and custom claims — one verifier for every
   route, so a revoked session or a demoted admin is refused everywhere.

   Tokens arrive ONLY as an Authorization: Bearer header. The historical
   ?token= query-parameter fallback was removed: an ID token in a URL leaks
   into proxy logs, browser history and the Referer header of any subsequent
   navigation. Document previews and downloads now fetch through the browser
   with a normal Authorization header (see seller-documents.js), and the
   tdoc responses additionally set Referrer-Policy: no-referrer.

   The admin gate mirrors the Firestore rules: the admin custom claim AND the
   live users/{uid}.role === 'admin' record must agree. */
import { errors } from '../../backend/src/server/economy/errors.mjs';
import { COLLECTIONS } from '../../backend/src/shared/constants.mjs';
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION, CURRENT_OMNI_POLICY_VERSION } from '../../backend/src/server/legal-acceptance-service.mjs';

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

/* Verifies the bearer token with the Admin SDK (revocation checked) and
   returns the trusted identity { uid, admin, email } or throws a 401 AppError. */
export async function authenticateRequest(req, { auth }) {
  if (!auth) {
    throw errors.internal('Authentication is not configured.', new Error('missing auth dependency'));
  }
  const token = extractBearerToken(req);
  if (!token) throw errors.unauthenticated('Sign in to continue.');

  try {
    const decoded = await auth.verifyIdToken(token, true);
    if (!decoded || !decoded.sub) throw new Error('token has no subject');
    return {
      uid: decoded.sub,
      admin: decoded.admin === true,
      email: decoded.email || null,
      emailVerified: decoded.email_verified === true
    };
  } catch (error) {
    if (error && error.name === 'AppError') throw error;
    throw errors.unauthenticated('Your session has expired or is invalid. Please sign in again.');
  }
}

/* Server-side account gate. Frontend dashboard routing is only a usability layer: every wallet, admin
   and document API must independently require a confirmed email address, an open account and the
   currently accepted policy versions. Registration and accept-terms are the only routes that
   intentionally do not call this helper. */
export async function requireCurrentLegalAcceptance(identity, { db } = {}) {
  if (!identity?.uid || !db) throw errors.unauthenticated('Sign in to continue.');
  if (identity.emailVerified !== true) {
    throw errors.forbidden('Confirm your email address from the message we sent you before continuing.', 'EMAIL_NOT_VERIFIED');
  }
  const snapshot = await db.collection(COLLECTIONS.USERS).doc(identity.uid).get();
  if (!snapshot.exists) throw errors.forbidden('Your TASARA account profile is not available.', 'PROFILE_REQUIRED');
  const profile = snapshot.data();
  if (profile.accountStatus === 'blocked') {
    throw errors.forbidden('This TASARA account is blocked. Contact TASARA support.', 'ACCOUNT_BLOCKED');
  }
  if (profile.accountStatus === 'closed') {
    throw errors.forbidden('This TASARA account has been closed.', 'ACCOUNT_CLOSED');
  }
  const current = profile.termsAccepted === true
    && profile.termsVersion === CURRENT_TERMS_VERSION
    && profile.privacyPolicyAccepted === true
    && profile.privacyPolicyVersion === CURRENT_PRIVACY_VERSION
    && profile.omniUseAcknowledged === true
    && profile.omniUsePolicyVersion === CURRENT_OMNI_POLICY_VERSION;
  if (!current) {
    throw errors.forbidden('Review and accept the current TASARA Terms, Privacy Policy and Omni network-use restriction before continuing.', 'LEGAL_ACCEPTANCE_REQUIRED');
  }
  return profile;
}

/* The admin gate: the verified admin claim and the current users/{uid}.role === 'admin' record must
   agree. A Firestore role change takes effect even while an older ID token still carries the claim. */
export async function requireAdmin(identity, { db } = {}) {
  if (!identity || identity.admin !== true) {
    throw errors.forbidden('Administrator access is required for this action.', 'ADMIN_REQUIRED');
  }
  const profile = await requireCurrentLegalAcceptance(identity, { db });
  if (profile.role !== 'admin') {
    throw errors.forbidden('Administrator access is required for this action.', 'ADMIN_REQUIRED');
  }
  return true;
}

/* The tdoc-route convenience: authenticate + requireAdmin in one call. */
export async function requireAdminIdentity(req, { auth, db }) {
  const identity = await authenticateRequest(req, { auth });
  await requireAdmin(identity, { db });
  return identity;
}

/* The UID embedded in a seller-document path or blob URL. */
export function documentOwnerUid(value) {
  const match = String(value).match(/seller-government-id\/([A-Za-z0-9_-]{6,128})\//);
  return match ? match[1] : '';
}

/* --------------------------------------------------------------------------
   Private Vercel Blob host pinning.

   Private Blob URLs use:
   https://<store-id>.private.blob.vercel-storage.com/<pathname>
   Government IDs must never be accepted from the public Blob host family or
   from an arbitrary hostname.
   -------------------------------------------------------------------------- */
const PRIVATE_BLOB_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.private\.blob\.vercel-storage\.com$/i;

export function isAllowedBlobHost(url) {
  const hostname = String(url?.hostname || '').toLowerCase();
  if (!PRIVATE_BLOB_HOST.test(hostname)) return false;

  // In deployed environments require the exact private store host. A family
  // fallback is retained only for local/emulator tests where no Vercel store
  // is configured; this prevents cross-store URLs from entering live records.
  const configuredHost = String(process.env.BLOB_STORE_HOST || '').trim().toLowerCase();
  if (configuredHost) return hostname === configuredHost;
  return process.env.NODE_ENV !== 'production';
}

/* Standard hardened headers for the tdoc responses (government documents
   must not linger in caches and must never leak a referer to the blob host). */
export function applyDocumentResponseHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
}

/* Serialises an AppError the same way the /api/v1 routes do, and applies the
   hardened document headers to the failure too. */
export function sendAppError(res, error, { requestId } = {}) {
  const appError = errors.from(error);
  applyDocumentResponseHeaders(res);
  const body = { error: appError.toJSON() };
  if (requestId) body.error.requestId = requestId;
  res.status(appError.status).json(body);
}
