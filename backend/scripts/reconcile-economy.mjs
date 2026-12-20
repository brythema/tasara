/* Read-only wallet reconciliation.

   Default: scans up to 5,000 transaction records and 5,000 wallet records in
   500-document pages. A capped scan is reported as PARTIAL, never ALL GOOD.

   Usage (from backend/):
     npm run reconcile:economy
     npm run reconcile:economy -- --full
     npm run reconcile:economy -- --max-transactions 2000 --max-wallets 1000
     npm run reconcile:economy -- --page-size 250

   A complete scan reads every document and can use substantial daily Firestore
   read quota. Run it during a quiet period because paginated reads are not a
   point-in-time snapshot. */

import { getAdminServices } from '../src/server/firebase-admin.mjs';
import {
  reconcileEconomy,
  RECONCILIATION_DEFAULT_MAX_DOCUMENTS,
  RECONCILIATION_DEFAULT_PAGE_SIZE
} from '../src/server/economy/reconciliation-service.mjs';

function option(name, fallback) {
  const equals = process.argv.find(arg => arg.startsWith(`${name}=`));
  if (equals) return equals.slice(name.length + 1);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function numberOption(name, fallback, maximum) {
  const raw = option(name, fallback);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new Error(`${name} must be an integer between 0 and ${maximum}.`);
  }
  return value;
}

try {
  const full = process.argv.includes('--full');
  const pageSize = numberOption('--page-size', RECONCILIATION_DEFAULT_PAGE_SIZE, 1_000);
  if (pageSize < 1) throw new Error('--page-size must be at least 1.');

  const maxTransactions = full
    ? Infinity
    : numberOption('--max-transactions', RECONCILIATION_DEFAULT_MAX_DOCUMENTS, Number.MAX_SAFE_INTEGER);
  const maxWallets = full
    ? Infinity
    : numberOption('--max-wallets', RECONCILIATION_DEFAULT_MAX_DOCUMENTS, Number.MAX_SAFE_INTEGER);

  const { db } = getAdminServices();
  const report = await reconcileEconomy({ db, pageSize, maxTransactions, maxWallets });
  console.log('TASARA Omni balance check');
  console.log('  Result          :', report.ok ? 'ALL GOOD' : report.complete ? 'PROBLEMS FOUND' : 'PARTIAL - NOT VERIFIED');
  if (report.initialised) {
    console.log('  Scan            :', report.complete ? 'complete' : 'capped / incomplete');
    console.log('  Recorded supply :', report.totalSupplyUnits / 1000, 'Omni');
    console.log('  Wallet documents:', report.walletCount);
    console.log('  Transactions    :', report.transactionCount);
    console.log('  Wallet balances :', report.walletTotalUnits === null ? 'not compared (partial scan)' : `${report.walletTotalUnits / 1000} Omni`);
  }
  for (const issue of report.issues) console.log('  -', issue);
  if (!report.ok) process.exitCode = report.complete ? 1 : 2;
} catch (error) {
  console.error('Balance check could not run:', error && error.message ? error.message : error);
  process.exitCode = 1;
}
