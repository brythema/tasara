/* Read-only balance check. Collection documents are visited in bounded pages so
   the process never loads every wallet and transaction document at once.

   The default manual command applies document caps to limit Spark read usage.
   A capped result is explicitly PARTIAL and is never reported as a successful
   reconciliation. Use `--full` for a complete scan, preferably during a quiet
   period because paginated reads are not a point-in-time Firestore snapshot. */

import { FieldPath } from 'firebase-admin/firestore';
import { ECONOMY_COLLECTIONS, SYSTEM_ISSUANCE_ACCOUNT_ID } from './constants.mjs';
import { storedUnits, formatOmniAmount } from './units.mjs';
import { configRef } from './store.mjs';

export const RECONCILIATION_DEFAULT_PAGE_SIZE = 500;
export const RECONCILIATION_DEFAULT_MAX_DOCUMENTS = 5_000;

function safeLimit(value, fallback, label, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === Infinity) return Infinity;
  if (value === undefined || value === null) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maximum) {
    throw new TypeError(`${label} must be an integer between 0 and ${maximum}.`);
  }
  return parsed;
}

async function visitCollectionPages({ db, collectionName, pageSize, maxDocuments, visit }) {
  let cursor = null;
  let count = 0;
  let hasMore = false;

  while (true) {
    // Fetch one probe document beyond the cap so an exact-size collection is
    // distinguishable from a genuinely truncated scan.
    const remainingIncludingProbe = Number.isFinite(maxDocuments)
      ? Math.max(1, maxDocuments + 1 - count)
      : pageSize;
    const requestSize = Math.min(pageSize, remainingIncludingProbe);
    let query = db.collection(collectionName)
      .orderBy(FieldPath.documentId())
      .limit(requestSize);
    if (cursor) query = query.startAfter(cursor);

    const snapshot = await query.get();
    if (!snapshot.size) break;

    for (const doc of snapshot.docs) {
      if (count >= maxDocuments) {
        hasMore = true;
        break;
      }
      visit(doc);
      count += 1;
    }

    if (hasMore || snapshot.size < requestSize) break;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }

  return { count, complete: !hasMore };
}

export async function reconcileEconomy({
  db,
  pageSize = RECONCILIATION_DEFAULT_PAGE_SIZE,
  maxTransactions = RECONCILIATION_DEFAULT_MAX_DOCUMENTS,
  maxWallets = RECONCILIATION_DEFAULT_MAX_DOCUMENTS
}) {
  const resolvedPageSize = safeLimit(pageSize, RECONCILIATION_DEFAULT_PAGE_SIZE, 'pageSize', 1_000);
  if (resolvedPageSize < 1) throw new TypeError('pageSize must be at least 1.');
  const transactionLimit = safeLimit(maxTransactions, RECONCILIATION_DEFAULT_MAX_DOCUMENTS, 'maxTransactions');
  const walletLimit = safeLimit(maxWallets, RECONCILIATION_DEFAULT_MAX_DOCUMENTS, 'maxWallets');

  const configSnap = await configRef(db).get();
  const config = configSnap.exists ? configSnap.data() : null;
  if (!config || config.initialised !== true) {
    return { ok: false, complete: false, initialised: false, issues: ['The Omni wallet has not been set up yet.'] };
  }

  const totalSupplyUnits = storedUnits(config.totalSupplyUnits);
  const rebuilt = new Map();
  const add = (id, delta) => {
    if (!id) return;
    rebuilt.set(id, (rebuilt.get(id) || 0) + delta);
  };

  const transactionScan = await visitCollectionPages({
    db,
    collectionName: ECONOMY_COLLECTIONS.TRANSACTIONS,
    pageSize: resolvedPageSize,
    maxDocuments: transactionLimit,
    visit: doc => {
      const tx = doc.data();
      add(tx.fromAccountId, -tx.amountUnits);
      add(tx.toAccountId, tx.amountUnits);
    }
  });

  const issues = [];
  if (!transactionScan.complete) {
    issues.push(`Partial scan: transaction records were capped at ${transactionScan.count}. Use --full to check the entire collection.`);
    issues.push('Wallet documents were not scanned and balance / total-supply comparisons were skipped because the transaction scan was incomplete.');
    return {
      ok: false,
      complete: false,
      initialised: true,
      totalSupplyUnits,
      walletTotalUnits: null,
      walletCount: null,
      transactionCount: transactionScan.count,
      issues
    };
  }

  let scannedWalletTotalUnits = 0;
  const walletScan = await visitCollectionPages({
    db,
    collectionName: ECONOMY_COLLECTIONS.WALLETS,
    pageSize: resolvedPageSize,
    maxDocuments: walletLimit,
    visit: doc => {
      const stored = storedUnits(doc.data().balanceUnits);
      scannedWalletTotalUnits += stored;
      const expected = rebuilt.get(doc.id) || 0;
      if (stored !== expected) {
        issues.push(`Wallet ${doc.id} holds ${formatOmniAmount(stored)} Omni but its records add up to ${formatOmniAmount(Math.max(expected, 0))}.`);
      }
      rebuilt.delete(doc.id);
    }
  });

  const complete = walletScan.complete;
  const walletTotalUnits = complete ? scannedWalletTotalUnits : null;
  if (complete) {
    for (const [id, amount] of rebuilt) {
      if (id !== SYSTEM_ISSUANCE_ACCOUNT_ID && amount !== 0) issues.push(`Records mention ${id} but it has no wallet.`);
    }
    if (walletTotalUnits !== totalSupplyUnits) {
      issues.push(`Wallets hold ${formatOmniAmount(walletTotalUnits)} Omni but the total supply is ${formatOmniAmount(totalSupplyUnits)}.`);
    }
  } else {
    issues.push(`Partial scan: wallets were capped at ${walletScan.count}. Use --full to check the entire collection.`);
    issues.push('Total-supply comparison was skipped because the wallet scan was incomplete.');
  }

  return {
    ok: complete && issues.length === 0,
    complete,
    initialised: true,
    totalSupplyUnits,
    walletTotalUnits,
    walletCount: walletScan.count,
    transactionCount: transactionScan.count,
    issues
  };
}
