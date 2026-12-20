/* Who may hold and move Omni. Every wallet service asks this module; none keeps its own rules.

   - Buyer: always (the account is active from registration).
   - Seller: only while the application is approved. Any edit sends it back to pending, which
     switches the wallet off again until an administrator approves it.
   - Administrator: always. Administrators share the treasury wallet.
   - A blocked (or legacy closed) account can do nothing.

   `read` adapts a document reference to a snapshot promise, so the same code runs outside a
   transaction (ref => ref.get()) and inside one (ref => transaction.get(ref)). */

import { errors } from './errors.mjs';
import { ROLES, SELLER_STATUSES, COLLECTIONS } from '../../shared/constants.mjs';
import { TREASURY_ACCOUNT_ID } from './constants.mjs';

export const ACCOUNT_STATUS = Object.freeze({ ACTIVE: 'active', BLOCKED: 'blocked', CLOSED: 'closed' });

export const isAccountOpen = status => status !== ACCOUNT_STATUS.BLOCKED && status !== ACCOUNT_STATUS.CLOSED;

const docRef = (read, collection, uid) => read._db.collection(collection).doc(uid);

export const walletIdFor = (uid, role) => (role === ROLES.ADMIN ? TREASURY_ACCOUNT_ID : uid);

function deny(role, reason, code = 'MEMBER_NOT_ELIGIBLE', extra = {}) {
  return { eligible: false, role, reason, code, ...extra };
}

export async function getHolder(read, uid) {
  const userSnap = await read(docRef(read, COLLECTIONS.USERS, uid));
  if (!userSnap.exists) return deny(null, 'Account not found.');

  const user = userSnap.data();
  const role = user.role;
  if (user.accountStatus === ACCOUNT_STATUS.BLOCKED) return deny(role, 'This account is blocked.', 'ACCOUNT_BLOCKED');
  if (user.accountStatus === ACCOUNT_STATUS.CLOSED) return deny(role, 'This account has been closed.', 'ACCOUNT_CLOSED');

  const holder = {
    eligible: true,
    uid,
    role,
    walletId: walletIdFor(uid, role),
    accountNumber: user.accountNumber,
    name: user.name || ''
  };

  if (role === ROLES.ADMIN) return holder;

  if (role === ROLES.BUYER) {
    const buyerSnap = await read(docRef(read, COLLECTIONS.BUYERS, uid));
    return buyerSnap.exists ? holder : deny(role, 'Buyer record not found.');
  }

  if (role === ROLES.SELLER) {
    const sellerSnap = await read(docRef(read, COLLECTIONS.SELLERS, uid));
    if (!sellerSnap.exists) return deny(role, 'Seller record not found.');
    const status = sellerSnap.data().status;
    return status === SELLER_STATUSES.APPROVED
      ? { ...holder, sellerStatus: status }
      : deny(role, 'The wallet opens once an administrator has approved the Merchant Steward application.', 'MEMBER_NOT_ELIGIBLE', { sellerStatus: status });
  }

  return deny(role, 'This account type cannot hold Omni.');
}

export async function ensureHolderEligible(read, uid, { who = 'This account' } = {}) {
  const holder = await getHolder(read, uid);
  if (!holder.eligible) {
    const message = who === 'This account' ? holder.reason : `${who} cannot receive Omni right now. ${holder.reason}`;
    throw errors.forbidden(message, holder.code);
  }
  return holder;
}

export function makeReader(db) {
  const read = ref => ref.get();
  read._db = db;
  return read;
}

export function makeTransactionReader(transaction, db) {
  const read = ref => transaction.get(ref);
  read._db = db;
  return read;
}
