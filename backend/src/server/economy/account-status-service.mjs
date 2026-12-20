/* Blocking and unblocking an account. Blocking:
     - marks the account blocked (every wallet and admin check then refuses it),
     - freezes its wallet so nothing moves in or out,
     - switches off its Firebase sign-in so it cannot log in.
   Nothing is deleted; unblocking turns all three back on. Balances and history stay exactly as they were. */

import { AUDIT_ACTION, MEMO_LIMITS } from './constants.mjs';
import { errors } from './errors.mjs';
import { ACCOUNT_STATUS } from './eligibility.mjs';
import { cleanMemo } from './validation.mjs';
import { walletRef, auditCollection, trustedTimestamp, newWalletDoc } from './store.mjs';
import { writeAudit } from './audit.mjs';
import { COLLECTIONS, ROLES } from '../../shared/constants.mjs';

const UID_PATTERN = /^[A-Za-z0-9_-]{6,128}$/;

export async function setAccountBlocked({ db, auth, actorUid, targetUid, blocked, reason }) {
  if (!actorUid) throw errors.unauthenticated();
  if (!UID_PATTERN.test(String(targetUid || ''))) throw errors.validation('A valid account is required.', 'MISSING_FIELD');
  if (targetUid === actorUid) throw errors.validation('You cannot block your own account.', 'MISSING_FIELD');
  if (typeof blocked !== 'boolean') throw errors.validation('Say whether to block or unblock the account.', 'MISSING_FIELD');
  const cleanReason = cleanMemo(reason, { required: true, maxLength: MEMO_LIMITS.STATUS_REASON, label: 'Reason' });

  const result = await db.runTransaction(async transaction => {
    const userRef = db.collection(COLLECTIONS.USERS).doc(targetUid);
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists) throw errors.notFound('That account does not exist.', 'MEMBER_NOT_FOUND');
    const user = userSnap.data();
    if (user.role === ROLES.ADMIN) throw errors.forbidden('Administrator accounts cannot be blocked here.', 'FORBIDDEN');
    const roleRef = db.collection(user.role === ROLES.BUYER ? COLLECTIONS.BUYERS : COLLECTIONS.SELLERS).doc(targetUid);
    const wallet = await transaction.get(walletRef(db, targetUid));

    const now = trustedTimestamp();
    const status = blocked ? ACCOUNT_STATUS.BLOCKED : ACCOUNT_STATUS.ACTIVE;
    const change = blocked
      ? { accountStatus: status, blockedAt: now, blockedBy: actorUid, blockReason: cleanReason, updatedAt: now }
      : { accountStatus: status, blockedAt: null, blockedBy: null, blockReason: '', updatedAt: now };
    transaction.update(userRef, change);
    transaction.update(roleRef, change);

    const walletStatus = blocked ? 'frozen' : 'active';
    if (wallet.exists) transaction.update(walletRef(db, targetUid), { status: walletStatus, updatedAt: now });
    else transaction.set(walletRef(db, targetUid), newWalletDoc({ ownerUid: targetUid, accountNumber: user.accountNumber, status: walletStatus }));

    writeAudit(transaction, auditCollection(db), {
      action: blocked ? AUDIT_ACTION.ACCOUNT_BLOCKED : AUDIT_ACTION.ACCOUNT_UNBLOCKED,
      actorUid,
      targetUid,
      detail: `${blocked ? 'Blocked' : 'Unblocked'} ${user.role} account ${user.accountNumber || ''}. ${cleanReason}`
    });
    return { ok: true, uid: targetUid, accountStatus: status };
  });

  return { ...result, signInDisabled: await syncSignIn(auth, targetUid, blocked) };
}

/* Sign-in is switched after the database change. If it fails, the account is still refused by every
   TASARA service, and the result tells the administrator so they can fix it in the Firebase console. */
async function syncSignIn(auth, uid, blocked) {
  if (!auth) return false;
  try {
    await auth.updateUser(uid, { disabled: blocked });
    if (blocked) await auth.revokeRefreshTokens(uid);
    return blocked;
  } catch (error) {
    console.error(`[account-status] could not ${blocked ? 'disable' : 'enable'} sign-in for ${uid}:`, error && error.message);
    return null;
  }
}
