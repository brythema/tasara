/* TASARA economy constants. Nothing here is a secret. */

export const ECONOMY_COLLECTIONS = Object.freeze({
  ECONOMY_CONFIG: 'economyConfig',
  WALLETS: 'wallets',
  TRANSACTIONS: 'transactions',
  AUDIT_LOGS: 'auditLogs'
});

export const ECONOMY_CONFIG_DOC = 'main';

/* Wallet ids. Every administrator account shares ONE platform wallet (the treasury): Omni an admin
   "sends" leaves the treasury, and Omni sent to an admin account lands in the treasury. The issuance
   account is only the "from" side of a supply record; it is never a wallet and never spendable.
   (Firestore reserves ids like __x__, so these use a single leading underscore.) */
export const TREASURY_ACCOUNT_ID = '_treasury';
export const SYSTEM_ISSUANCE_ACCOUNT_ID = '_system_issuance';

export const TRANSACTION_TYPE = Object.freeze({
  SUPPLY: 'SUPPLY',                       // Omni created (first 10,000, or a later increase)
  ADMIN_ALLOCATION: 'ADMIN_ALLOCATION',   // sent by an administrator (from the treasury)
  MEMBER_TRANSFER: 'MEMBER_TRANSFER',     // sent by a buyer or seller
  REVERSAL: 'REVERSAL'                    // an administrator's correction of one of the above
});

export const REVERSIBLE_TRANSACTION_TYPES = Object.freeze([
  TRANSACTION_TYPE.ADMIN_ALLOCATION,
  TRANSACTION_TYPE.MEMBER_TRANSFER
]);

export const TRANSACTION_STATUS = Object.freeze({ POSTED: 'POSTED' });
export const WALLET_STATUS = Object.freeze({ ACTIVE: 'active', FROZEN: 'frozen' });

/* Omni is stored as integer subunits (1 Omni = 1,000 subunits = three decimal places). */
export const OMNI_SUBUNITS_PER_COIN = 1000;
export const INITIAL_SUPPLY_OMNI = 10000;
export const MAX_SINGLE_AMOUNT_OMNI = 1_000_000_000;

export const UNIT_CODE = 'OMNI';
export const UNIT_LABEL = 'Omni';

export const AUDIT_ACTION = Object.freeze({
  SUPPLY_ISSUED: 'SUPPLY_ISSUED',
  ADMIN_ALLOCATION_POSTED: 'ADMIN_ALLOCATION_POSTED',
  MEMBER_TRANSFER_POSTED: 'MEMBER_TRANSFER_POSTED',
  TRANSACTION_REVERSED: 'TRANSACTION_REVERSED',
  WALLET_FROZEN: 'WALLET_FROZEN',
  WALLET_UNFROZEN: 'WALLET_UNFROZEN',
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  ACCOUNT_UNBLOCKED: 'ACCOUNT_UNBLOCKED',
  KYC_DOCUMENT_VIEWED: 'KYC_DOCUMENT_VIEWED',
  SELLER_DETAILS_EDITED: 'SELLER_DETAILS_EDITED'
});

export const MEMO_LIMITS = Object.freeze({
  TRANSFER: 140,
  ALLOCATION: 200,
  REVERSAL_REASON: 200,
  STATUS_REASON: 200,
  SETTLEMENT_REFERENCE: 200
});

export const HISTORY_DEFAULT_LIMIT = 25;
export const HISTORY_MAX_LIMIT = 100;
export const SUPPLY_REPORT_MAX_WALLETS = 500;
