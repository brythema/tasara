import { getAdminServices } from './firebase-admin.mjs';
import { COLLECTIONS } from '../shared/constants.mjs';
import { FieldValue } from 'firebase-admin/firestore';
import { createAccountCode, isAccountCode } from './account-code.mjs';

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export async function provisionAdmin({
  email,
  password,
  name,
  resetPassword = false,
  serviceAccount
}) {
  const { auth, db } = getAdminServices({ serviceAccount });
  const normalizedEmail = String(email).trim().toLowerCase();
  // Validate BEFORE touching Auth so a weak password never creates an account.
  if (password && String(password).length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(`Administrator passwords must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`);
  }

  let user = null;
  try {
    user = await auth.getUserByEmail(normalizedEmail);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
  }

  if (user) {
    /* Never turn an existing MEMBER into an administrator. That would flip the
       role of an account that may hold a funded wallet and leave its buyer /
       seller profile orphaned. Use a dedicated, new email for administrators. */
    const [userDoc, buyerDoc, sellerDoc] = await Promise.all([
      db.collection(COLLECTIONS.USERS).doc(user.uid).get(),
      db.collection(COLLECTIONS.BUYERS).doc(user.uid).get(),
      db.collection(COLLECTIONS.SELLERS).doc(user.uid).get()
    ]);
    if ((userDoc.exists && userDoc.data().role !== 'admin') || buyerDoc.exists || sellerDoc.exists) {
      throw new Error(`${normalizedEmail} is an existing member account. Provision administrators with a separate email address.`);
    }
    // The operator vets administrator emails, so they never need the inbox confirmation step.
    if (!user.emailVerified) user = await auth.updateUser(user.uid, { emailVerified: true });
    // An existing administrator's password is only changed on explicit request.
    if (resetPassword) {
      if (!password) throw new Error('A new password is required with --reset-password.');
      user = await auth.updateUser(user.uid, { password });
    }
  } else {
    if (!password) throw new Error('A password is required to create a new administrator.');
    user = await auth.createUser({ email: normalizedEmail, password, displayName: name, emailVerified: true });
  }

  // Merge, don't overwrite: keep any other custom claims already on the account.
  await auth.setCustomUserClaims(user.uid, { ...(user.customClaims || {}), admin: true, role: 'admin' });
  // Drop sessions issued before the claim change so stale tokens stop working.
  await auth.revokeRefreshTokens(user.uid);

  const userRef = db.collection(COLLECTIONS.USERS).doc(user.uid);
  const accountNumber = await db.runTransaction(async transaction => {
    const existing = await transaction.get(userRef);
    const priorCode = existing.exists && isAccountCode(existing.data().accountNumber)
      ? existing.data().accountNumber
      : '';
    let code = priorCode;
    let registryRef = code ? db.collection(COLLECTIONS.ACCOUNT_NUMBERS).doc(code) : null;

    if (registryRef) {
      const registry = await transaction.get(registryRef);
      if (registry.exists && registry.data().uid !== user.uid) {
        throw new Error(`Account code ${code} is already assigned to another user.`);
      }
      if (!registry.exists) {
        transaction.create(registryRef, {
          uid: user.uid,
          accountNumber: code,
          createdAt: FieldValue.serverTimestamp()
        });
      }
    } else {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = createAccountCode();
        const candidateRef = db.collection(COLLECTIONS.ACCOUNT_NUMBERS).doc(candidate);
        const candidateSnapshot = await transaction.get(candidateRef);
        if (!candidateSnapshot.exists) {
          code = candidate;
          registryRef = candidateRef;
          break;
        }
      }
      if (!code || !registryRef) throw new Error('Unable to reserve a unique administrator account code.');
      transaction.create(registryRef, {
        uid: user.uid,
        accountNumber: code,
        createdAt: FieldValue.serverTimestamp()
      });
    }

    const legacyCode = existing.exists && existing.data().accountNumber && !isAccountCode(existing.data().accountNumber)
      ? { legacyAccountNumber: existing.data().accountNumber }
      : {};
    transaction.set(userRef, {
      name: String(name || user.displayName || '').trim(),
      email: normalizedEmail,
      role: 'admin',
      accountNumber: code,
      ...legacyCode,
      createdAt: existing.exists ? existing.data().createdAt : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return code;
  });

  return { uid: user.uid, email: normalizedEmail, role: 'admin', accountNumber };
}
