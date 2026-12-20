/* Shared input checks for the wallet services. Every Omni amount passes through assertOmniAmount(),
   so no endpoint has its own amount rules. */

import { errors } from './errors.mjs';
import { OMNI_SUBUNITS_PER_COIN, MAX_SINGLE_AMOUNT_OMNI } from './constants.mjs';

/* Public amounts are Omni with up to three decimals. They are stored as integer subunits
   (1 Omni = 1,000 subunits), parsed without floating-point arithmetic. */
export function assertOmniAmount(value) {
  const text = typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : (typeof value === 'string' ? value.trim() : '');
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) {
    throw errors.validation('Enter an amount of Omni with no more than three decimal places.', 'INVALID_AMOUNT');
  }
  const subunits = BigInt(match[1]) * BigInt(OMNI_SUBUNITS_PER_COIN) + BigInt((match[2] || '').padEnd(3, '0') || '0');
  if (subunits <= 0n || subunits > BigInt(MAX_SINGLE_AMOUNT_OMNI) * BigInt(OMNI_SUBUNITS_PER_COIN)) {
    throw errors.validation('Amount must be greater than zero.', 'INVALID_AMOUNT');
  }
  return Number(subunits);
}

const ACCOUNT_CODE_PATTERN = /^[A-Z][A-Z0-9]{7}$/;

export function assertAccountNumber(value, { label = 'Account number' } = {}) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!ACCOUNT_CODE_PATTERN.test(code)) {
    throw errors.validation(`${label} must be an 8-character code beginning with a letter.`, 'INVALID_ACCOUNT_NUMBER');
  }
  return code;
}

export function cleanMemo(value, { required = false, maxLength, label = 'Memo' } = {}) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw errors.validation(`${label} is required.`, 'INVALID_MEMO');
  if (text.length > maxLength) throw errors.validation(`${label} must be ${maxLength} characters or fewer.`, 'INVALID_MEMO');
  return text;
}

/* The browser may never choose identity, balances or status. A request carrying these keys is rejected. */
const FORBIDDEN_REQUEST_FIELDS = new Set([
  'uid', 'actorUid', 'role', 'isAdmin', 'admin', 'balance', 'balanceUnits',
  'status', 'fromAccountId', 'toAccountId', 'walletId', 'accountId',
  'senderUid', 'recipientUid', 'createdAt', 'updatedAt', 'transactionId'
]);

export function assertNoForbiddenFields(body, allowedKeys = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_REQUEST_FIELDS.has(key) && !allowed.has(key)) {
      throw errors.validation(`The field "${key}" is managed by TASARA and cannot be submitted.`, 'UNEXPECTED_FIELD');
    }
  }
}

/* The Idempotency-Key header is a client-made UUID per action. The server uses it as the transaction's
   document id, so a double-tap or a retry after a lost response can never post the same action twice. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertRequestKey(rawKey) {
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!UUID_PATTERN.test(key)) {
    throw errors.validation('A valid Idempotency-Key (UUID) header is required for this action.', 'INVALID_IDEMPOTENCY_KEY');
  }
  return key.toLowerCase();
}
