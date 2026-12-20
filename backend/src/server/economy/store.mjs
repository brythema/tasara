/* Shared Firestore helpers for the wallet services. */

import { Timestamp } from 'firebase-admin/firestore';
import {
  ECONOMY_COLLECTIONS,
  ECONOMY_CONFIG_DOC,
  TRANSACTION_STATUS,
  UNIT_CODE,
  UNIT_LABEL,
  TREASURY_ACCOUNT_ID
} from './constants.mjs';
import { errors } from './errors.mjs';
import { COLLECTIONS } from '../../shared/constants.mjs';
import { storedUnits } from './units.mjs';

export const walletRef = (db, walletId) => db.collection(ECONOMY_COLLECTIONS.WALLETS).doc(walletId);
export const configRef = db => db.collection(ECONOMY_COLLECTIONS.ECONOMY_CONFIG).doc(ECONOMY_CONFIG_DOC);
export const transactionsCollection = db => db.collection(ECONOMY_COLLECTIONS.TRANSACTIONS);
export const auditCollection = db => db.collection(ECONOMY_COLLECTIONS.AUDIT_LOGS);

export const trustedTimestamp = () => Timestamp.fromDate(new Date());

/* A new wallet starts empty and active. Buyers and sellers get one at registration. */
export function newWalletDoc({ ownerUid = null, accountType = 'member', accountNumber = null, status = 'active' } = {}) {
  const now = trustedTimestamp();
  return { ownerUid, accountType, accountNumber, balanceUnits: 0, status, createdAt: now, updatedAt: now };
}

export async function readWallet(read, walletId) {
  const snap = await read(walletRef(read._db, walletId));
  if (!snap.exists) return null;
  const data = snap.data();
  return { ...data, balanceUnits: storedUnits(data.balanceUnits) };
}

/* Finds the account that owns an account code. Inside a transaction the lookup is part of it. */
export async function resolveAccountHolder(db, accountNumber, transaction = null) {
  const query = db.collection(COLLECTIONS.USERS).where('accountNumber', '==', accountNumber).limit(2);
  const snapshot = await (transaction ? transaction.get(query) : query.get());
  if (snapshot.empty) return null;
  if (snapshot.size > 1) {
    throw errors.internal('Account number lookup returned more than one account.', new Error(`duplicate accountNumber ${accountNumber}`));
  }
  const first = snapshot.docs[0];
  return { uid: first.id, user: first.data() };
}

export async function readEconomyConfig(read) {
  const snap = await read(configRef(read._db));
  return snap.exists ? snap.data() : null;
}

export function requireEconomy(config) {
  if (!config || config.initialised !== true) {
    throw errors.conflict('The Omni wallet has not been set up yet.', 'ECONOMY_NOT_INITIALISED');
  }
  return config;
}

export const unitInfo = () => ({ unitCode: UNIT_CODE, unitLabel: UNIT_LABEL });

export const toIso = value => {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return new Date(value.toMillis()).toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
};

/* The permanent record of one movement of Omni. Written once; only `reversedBy` is ever added later. */
export function buildTransactionDoc({
  transactionId, type, amountUnits, from, to, actorUid, memo = '', reference = '',
  fromBalanceAfterUnits, toBalanceAfterUnits, reversalOfTransactionId = null, createdAt
}) {
  return {
    transactionId,
    type,
    status: TRANSACTION_STATUS.POSTED,
    amountUnits,
    unitCode: UNIT_CODE,
    fromAccountId: from.walletId,
    toAccountId: to.walletId,
    fromName: from.name || '',
    toName: to.name || '',
    fromAccountNumber: from.accountNumber || null,
    toAccountNumber: to.accountNumber || null,
    fromBalanceAfterUnits,
    toBalanceAfterUnits,
    participants: [from.walletId, to.walletId],
    actorUid: actorUid || null,
    memo: memo || '',
    settlementReference: reference || '',
    reversalOfTransactionId,
    reversedBy: null,
    createdAt
  };
}

export function receiptFromTransaction(data) {
  return {
    transactionId: data.transactionId,
    type: data.type,
    status: data.status,
    amountUnits: data.amountUnits,
    unitCode: UNIT_CODE,
    unitLabel: UNIT_LABEL,
    fromAccountId: data.fromAccountId,
    toAccountId: data.toAccountId,
    balances: { from: data.fromBalanceAfterUnits, to: data.toBalanceAfterUnits },
    memo: data.memo || '',
    createdAt: toIso(data.createdAt),
    ...(data.reversalOfTransactionId ? { reversalOfTransactionId: data.reversalOfTransactionId } : {})
  };
}

/* A party shown on a record: administrators appear as TASARA (the platform), never by personal name. */
export function partyOf(holder) {
  return {
    walletId: holder.walletId,
    name: holder.role === 'admin' ? 'TASARA' : holder.name,
    accountNumber: holder.accountNumber || null
  };
}

export const ISSUANCE_PARTY = Object.freeze({ walletId: '_system_issuance', name: 'TASARA issuance', accountNumber: null });
export const TREASURY_PARTY = Object.freeze({ walletId: TREASURY_ACCOUNT_ID, name: 'TASARA', accountNumber: null });
