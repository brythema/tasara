import {
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {
  doc,
  getDoc
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { COLLECTIONS, ROLES } from './constants.js';
import { getSellerTier } from './tiers.js';

function cleanEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export const CURRENT_TERMS_VERSION = '2026-12-10';
export const CURRENT_PRIVACY_VERSION = '2026-12-07';
export const CURRENT_OMNI_POLICY_VERSION = '2026-12-10';

export function hasCurrentLegalAcceptance(profile) {
  return Boolean(profile
    && profile.termsAccepted === true
    && profile.termsVersion === CURRENT_TERMS_VERSION
    && profile.privacyPolicyAccepted === true
    && profile.privacyPolicyVersion === CURRENT_PRIVACY_VERSION
    && profile.omniUseAcknowledged === true
    && profile.omniUsePolicyVersion === CURRENT_OMNI_POLICY_VERSION);
}

function validateCommon({ name, email, password, phone, address }) {
  if (!String(name ?? '').trim() || !cleanEmail(email) || !String(phone ?? '').trim() || !String(address ?? '').trim()) {
    throw new Error('Please complete every required field.');
  }
  if (String(password ?? '').length < 8) throw new Error('Password must be at least 8 characters.');
}

async function submitRegistrationToServer(user, payload) {
  const token = await user.getIdToken();
  let response;
  try {
    response = await fetch('/api/v1/register-account', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
  } catch (_) {
    throw new Error('The TASARA registration service could not be reached. Check your connection and try again.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError = result?.error || {};
    const error = new Error(apiError.message || 'Your TASARA profile could not be created.');
    error.code = apiError.code || 'REGISTRATION_FAILED';
    error.status = response.status;
    throw error;
  }
  return result.result;
}

export async function registerBuyer({ auth, name, email, password, phone, address, dateOfBirth, termsAccepted, privacyAccepted, omniAcknowledged }) {
  validateCommon({ name, email, password, phone, address });
  if (!dateOfBirth || termsAccepted !== true || privacyAccepted !== true || omniAcknowledged !== true) {
    throw new Error('Enter your date of birth, accept the TASARA Terms, acknowledge the Privacy Policy, and accept the Omni network-use rules.');
  }
  const credential = await createUserWithEmailAndPassword(auth, cleanEmail(email), password);
  try {
    await submitRegistrationToServer(credential.user, {
      role: ROLES.BUYER, name, phone, address, dateOfBirth, termsAccepted, privacyAccepted, omniAcknowledged
    });
    await sendVerificationEmail(credential.user).catch(() => {}); // the verification page offers a resend
    return credential.user;
  } catch (error) {
    try { await deleteUser(credential.user); } catch (_) { /* server-side profile state remains authoritative */ }
    throw error;
  }
}

export async function registerSeller({
  auth, name, email, password, phone, address, businessName, businessLocation, tier,
  dateOfBirth, termsAccepted, privacyAccepted, omniAcknowledged
}) {
  validateCommon({ name, email, password, phone, address });
  if (!String(businessName ?? '').trim() || !String(businessLocation ?? '').trim()) {
    throw new Error('Please complete the business details.');
  }
  if (!dateOfBirth || termsAccepted !== true || privacyAccepted !== true || omniAcknowledged !== true) {
    throw new Error('Enter your date of birth, accept the TASARA Terms, acknowledge the Privacy Policy, and accept the Omni network-use rules.');
  }
  const resolvedTier = getSellerTier(tier);
  const credential = await createUserWithEmailAndPassword(auth, cleanEmail(email), password);
  try {
    await submitRegistrationToServer(credential.user, {
      role: ROLES.SELLER, name, phone, address, dateOfBirth, termsAccepted, privacyAccepted, omniAcknowledged,
      businessName, businessLocation, tier: resolvedTier.id
    });
    await sendVerificationEmail(credential.user).catch(() => {}); // the verification page offers a resend
    return credential.user;
  } catch (error) {
    try { await deleteUser(credential.user); } catch (_) { /* best-effort Auth cleanup; no profile is created on rejection */ }
    throw error;
  }
}

async function validateSignedInUser({ auth, db, user }) {
  const snapshot = await getDoc(doc(db, COLLECTIONS.USERS, user.uid));
  if (!snapshot.exists()) {
    await signOut(auth);
    throw new Error('Account profile is missing. Please contact TASARA support.');
  }

  const profile = snapshot.data();
  if (![ROLES.BUYER, ROLES.SELLER, ROLES.ADMIN].includes(profile.role)) {
    await signOut(auth);
    throw new Error('This account does not have a valid TASARA role.');
  }

  if (profile.role === ROLES.ADMIN) {
    const tokenResult = await getIdTokenResult(user);
    if (tokenResult.claims.admin !== true) {
      await signOut(auth);
      throw new Error('This account is marked as admin but is not provisioned for administrator access.');
    }
  }

  return Object.freeze({ authUser: user, profile });
}

export async function signIn({ auth, db, email, password }) {
  const credential = await signInWithEmailAndPassword(auth, cleanEmail(email), password);
  return validateSignedInUser({ auth, db, user: credential.user });
}

export async function getCurrentProfile({ auth, db }) {
  if (!auth.currentUser) return null;
  const snapshot = await getDoc(doc(db, COLLECTIONS.USERS, auth.currentUser.uid));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

/* Every TASARA page that needs a signed-in member goes through here. A signed-in user who has not
   confirmed their email is sent to the verification page instead of the page they asked for; only that
   page passes requireVerified: false. */
export function observeAuth({ auth }, callback, { requireVerified = true } = {}) {
  return onAuthStateChanged(auth, user => {
    if (user && requireVerified && !user.emailVerified) {
      window.location.replace('verify-email.html');
      return;
    }
    callback(user);
  });
}

export function sendVerificationEmail(user) {
  return sendEmailVerification(user);
}

/* Re-reads the account and, once the email is confirmed, refreshes the ID token: the server reads
   email_verified from the token, so a stale token would still be refused. */
export async function refreshEmailVerification(user) {
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true);
  return true;
}

export function logout({ auth }) {
  return signOut(auth);
}

export function resetPassword({ auth, email }) {
  return sendPasswordResetEmail(auth, cleanEmail(email));
}

export function getUserFriendlyAuthError(error) {
  const code = String(error?.code || '');
  const messages = {
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/invalid-login-credentials': 'Email or password is incorrect.',
    'auth/user-not-found': 'No TASARA account was found for that email.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/email-already-in-use': 'An account already exists with this email address.',
    'auth/weak-password': 'Firebase rejected this password as too weak. Use at least 8 characters.',
    'auth/too-many-requests': 'Too many attempts. Please wait a little and try again.',
    'auth/multi-factor-auth-required': 'This account still has a legacy second-factor requirement. Contact TASARA support to resolve the old authenticator enrolment before signing in.',
    'auth/network-request-failed': 'Network connection failed. Check your connection and try again.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled in this Firebase project.'
  };
  return messages[code] || error?.message || 'Something went wrong. Please try again.';
}
