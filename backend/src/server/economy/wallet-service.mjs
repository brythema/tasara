/* Read views of the wallet (member and administrator) plus freezing/unfreezing a wallet. */

import { COLLECTIONS, ROLES } from '../../shared/constants.mjs';
import {
  AUDIT_ACTION, MEMO_LIMITS, HISTORY_DEFAULT_LIMIT, HISTORY_MAX_LIMIT, SUPPLY_REPORT_MAX_WALLETS,
  TREASURY_ACCOUNT_ID, UNIT_CODE, UNIT_LABEL
} from './constants.mjs';
import { errors } from './errors.mjs';
import { ensureHolderEligible, getHolder, makeReader } from './eligibility.mjs';
import { assertAccountNumber, cleanMemo } from './validation.mjs';
import {
  walletRef, configRef, transactionsCollection, auditCollection, readWallet, readEconomyConfig,
  requireEconomy, resolveAccountHolder, trustedTimestamp, newWalletDoc, toIso
} from './store.mjs';
import { writeAudit } from './audit.mjs';
import { storedUnits } from './units.mjs';

const TRANSACTION_ID = /^[A-Za-z0-9_-]{6,160}$/;

/* ---------- the signed-in person's own wallet ---------- */

export async function getMemberWalletView({ db, actorUid }) {
  const read = makeReader(db);
  const holder = await ensureHolderEligible(read, actorUid);
  const [wallet, config] = await Promise.all([readWallet(read, holder.walletId), readEconomyConfig(read)]);
  return {
    accountNumber: holder.accountNumber,
    name: holder.name,
    role: holder.role,
    balanceUnits: wallet ? wallet.balanceUnits : 0,
    status: wallet ? wallet.status : 'active',
    unitCode: UNIT_CODE,
    unitLabel: UNIT_LABEL,
    totalSupplyUnits: config ? storedUnits(config.totalSupplyUnits) : 0
  };
}

export function parseHistoryParams(searchParams) {
  let limit = Number.parseInt(String(searchParams.get('limit') || ''), 10);
  if (!Number.isSafeInteger(limit) || limit <= 0) limit = HISTORY_DEFAULT_LIMIT;
  if (limit > HISTORY_MAX_LIMIT) limit = HISTORY_MAX_LIMIT;
  const cursor = searchParams.get('cursor') || null;
  return { limit, cursor };
}

/* One page of records, newest first. The cursor is simply the id of the last record shown. */
async function pageOf(db, query, { limit, cursor }, accept = () => true) {
  let ordered = query.orderBy('createdAt', 'desc');
  if (cursor) {
    if (typeof cursor !== 'string' || !TRANSACTION_ID.test(cursor)) throw errors.validation('Invalid page cursor.');
    const anchor = await transactionsCollection(db).doc(cursor).get();
    if (!anchor.exists || !accept(anchor.data())) throw errors.validation('Invalid page cursor.');
    ordered = ordered.startAfter(anchor);
  }
  const snapshot = await ordered.limit(limit + 1).get();
  const docs = snapshot.docs.slice(0, limit).map(d => d.data());
  const nextCursor = snapshot.docs.length > limit ? docs[docs.length - 1].transactionId : null;
  return { docs, nextCursor };
}

function memberItem(data, walletId) {
  const outgoing = data.fromAccountId === walletId;
  return {
    transactionId: data.transactionId,
    type: data.type,
    direction: outgoing ? 'DEBIT' : 'CREDIT',
    amountUnits: data.amountUnits,
    balanceAfterUnits: outgoing ? data.fromBalanceAfterUnits : data.toBalanceAfterUnits,
    counterpartyName: (outgoing ? data.toName : data.fromName) || '',
    counterpartyAccountNumber: (outgoing ? data.toAccountNumber : data.fromAccountNumber) || null,
    memo: data.memo || '',
    reversedBy: data.reversedBy || null,
    reversalOfTransactionId: data.reversalOfTransactionId || null,
    createdAt: toIso(data.createdAt)
  };
}

export async function getMemberHistory({ db, actorUid, limit = HISTORY_DEFAULT_LIMIT, cursor = null }) {
  const holder = await ensureHolderEligible(makeReader(db), actorUid);
  const query = transactionsCollection(db).where('participants', 'array-contains', holder.walletId);
  const { docs, nextCursor } = await pageOf(db, query, { limit, cursor },
    data => Array.isArray(data.participants) && data.participants.includes(holder.walletId));
  return { items: docs.map(data => memberItem(data, holder.walletId)), nextCursor };
}

/* ---------- administrator views ---------- */

export async function getAdminSupplySummary({ db }) {
  const read = makeReader(db);
  const config = requireEconomy(await readEconomyConfig(read));
  const treasury = await readWallet(read, TREASURY_ACCOUNT_ID);
  const totalSupplyUnits = storedUnits(config.totalSupplyUnits);
  const treasuryUnits = treasury ? treasury.balanceUnits : 0;
  const funded = await db.collection('wallets').where('balanceUnits', '>', 0).limit(SUPPLY_REPORT_MAX_WALLETS + 1).get();
  const members = funded.docs.filter(d => d.id !== TREASURY_ACCOUNT_ID);
  return {
    unitCode: UNIT_CODE,
    unitLabel: UNIT_LABEL,
    totalSupplyUnits,
    treasuryUnits,
    circulatingUnits: totalSupplyUnits - treasuryUnits,
    fundedWalletCount: Math.min(members.length, SUPPLY_REPORT_MAX_WALLETS),
    fundedWalletCountCapped: members.length > SUPPLY_REPORT_MAX_WALLETS,
    treasuryStatus: treasury ? treasury.status : 'active'
  };
}

export async function listAdminTransactions({ db, limit = HISTORY_DEFAULT_LIMIT, cursor = null }) {
  const { docs, nextCursor } = await pageOf(db, transactionsCollection(db), { limit, cursor });
  return {
    items: docs.map(data => ({
      transactionId: data.transactionId,
      type: data.type,
      status: data.status,
      amountUnits: data.amountUnits,
      unitCode: data.unitCode,
      fromAccountId: data.fromAccountId,
      toAccountId: data.toAccountId,
      fromName: data.fromName || '',
      toName: data.toName || '',
      fromAccountNumber: data.fromAccountNumber || null,
      toAccountNumber: data.toAccountNumber || null,
      recipientAccountNumber: data.toAccountNumber || null,
      actorUid: data.actorUid || null,
      memo: data.memo || '',
      settlementReference: data.settlementReference || '',
      reversalOfTransactionId: data.reversalOfTransactionId || null,
      reversedBy: data.reversedBy || null,
      createdAt: toIso(data.createdAt)
    })),
    nextCursor
  };
}

/* An administrator looks up any account by its code: who it is, whether it can use Omni, its wallet
   and its latest five records. */
export async function adminLookupWallet({ db, accountNumber }) {
  const code = assertAccountNumber(accountNumber);
  const found = await resolveAccountHolder(db, code);
  if (!found) throw errors.notFound('No TASARA account matches that account code.', 'MEMBER_NOT_FOUND');
  const read = makeReader(db);
  const holder = await getHolder(read, found.uid);
  const walletId = holder.walletId || found.uid;
  const wallet = await readWallet(read, walletId);
  const recent = await transactionsCollection(db)
    .where('participants', 'array-contains', walletId)
    .orderBy('createdAt', 'desc')
    .limit(5)
    .get();
  return {
    member: {
      accountNumber: code,
      name: found.user.name || '',
      role: found.user.role,
      sellerStatus: holder.sellerStatus || null,
      accountStatus: found.user.accountStatus || 'active',
      eligible: holder.eligible === true,
      ineligibleReason: holder.eligible ? null : holder.reason
    },
    wallet: {
      exists: Boolean(wallet),
      isTreasury: walletId === TREASURY_ACCOUNT_ID,
      status: wallet ? wallet.status : 'active',
      balanceUnits: wallet ? wallet.balanceUnits : 0,
      unitLabel: UNIT_LABEL
    },
    recent: recent.docs.map(d => memberItem(d.data(), walletId))
  };
}

/* Freeze or unfreeze one member's wallet. Nothing moves; the reason goes in the audit trail. */
export async function setWalletStatus({ db, actorUid, accountNumber, status, reason }) {
  if (!actorUid) throw errors.unauthenticated();
  const code = assertAccountNumber(accountNumber);
  if (status !== 'active' && status !== 'frozen') {
    throw errors.validation('Status must be active or frozen.', 'INVALID_WALLET_STATUS');
  }
  const cleanReason = cleanMemo(reason, { required: true, maxLength: MEMO_LIMITS.STATUS_REASON, label: 'Reason' });

  return db.runTransaction(async transaction => {
    const query = db.collection(COLLECTIONS.USERS).where('accountNumber', '==', code).limit(2);
    const found = await transaction.get(query);
    if (found.empty) throw errors.notFound('No TASARA account matches that account code.', 'MEMBER_NOT_FOUND');
    const uid = found.docs[0].id;
    const user = found.docs[0].data();
    if (user.role === ROLES.ADMIN) {
      throw errors.validation('The platform wallet cannot be frozen.', 'INVALID_WALLET_STATUS');
    }
    const wallet = await transaction.get(walletRef(db, uid));
    const current = wallet.exists ? wallet.data().status : 'active';
    if (current === status) return { accountNumber: code, status, unchanged: true };

    const now = trustedTimestamp();
    if (wallet.exists) transaction.update(walletRef(db, uid), { status, updatedAt: now });
    else transaction.set(walletRef(db, uid), newWalletDoc({ ownerUid: uid, accountNumber: code, status }));
    writeAudit(transaction, auditCollection(db), {
      action: status === 'frozen' ? AUDIT_ACTION.WALLET_FROZEN : AUDIT_ACTION.WALLET_UNFROZEN,
      actorUid,
      targetUid: uid,
      detail: `${status === 'frozen' ? 'Froze' : 'Unfroze'} the wallet of ${code}. ${cleanReason}`
    });
    return { accountNumber: code, status, unchanged: false };
  });
}
