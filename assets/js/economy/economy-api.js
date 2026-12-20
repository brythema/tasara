/* TASARA economy API client (guide section 12.1).

   The only way the browser talks to the wallet backend: same-origin fetches
   to /api/v1/* with the signed-in user's Firebase ID token. This module
   NEVER writes to Firestore financial collections and holds no server
   configuration.

   Mutation idempotency: every POST generates an Idempotency-Key UUID when
   the user BEGINS one logical action; the caller keeps that key while
   retrying the same action (e.g. after a timeout) so the backend returns
   the original receipt instead of paying twice. A new action gets a new
   key via createIdempotencyKey(). */

import { getFirebaseServices } from '../firebase/firebase-client.js';

export function createIdempotencyKey() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  // Older browsers: build a v4-shaped UUID from random values.
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

function requireUser() {
  const services = getFirebaseServices();
  if (!services.auth.currentUser) {
    throw new Error('Your session has ended. Please sign in again.');
  }
  return services;
}

async function request(path, { method = 'GET', body = null, idempotencyKey = null } = {}) {
  const services = requireUser();
  const token = await services.auth.currentUser.getIdToken();

  const headers = { Authorization: `Bearer ${token}` };
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body)
    });
  } catch (networkError) {
    // Timeout / offline / uncertain result: the caller may safely retry with
    // the SAME idempotency key — the backend returns the original receipt.
    const error = new Error('The network request did not complete. Check your connection and retry — you will not be charged twice.');
    error.retryable = true;
    throw error;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError = payload && payload.error ? payload.error : {};
    const error = new Error(apiError.message || 'The request could not be completed.');
    error.code = apiError.code || 'UNKNOWN';
    error.status = response.status;
    throw error;
  }
  return payload;
}

/* ---------- member endpoints ---------- */

export function getWallet() {
  return request('/api/v1/wallet');
}

export function getWalletTransactions({ limit = 10, cursor = null } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return request(`/api/v1/wallet-transactions?${params.toString()}`);
}

/* `idempotencyKey` must be held by the caller across retries of one logical
   transfer; pass a fresh createIdempotencyKey() for a new transfer. */
export function postTransfer({ recipientAccountNumber, amountOmni, memo = '', idempotencyKey }) {
  return request('/api/v1/transfers', {
    method: 'POST',
    body: { recipientAccountNumber: String(recipientAccountNumber).trim().toUpperCase(), amountOmni: String(amountOmni), memo },
    idempotencyKey
  });
}

/* ---------- admin endpoints ---------- */

export function adminAllocate({ recipientAccountNumber, amountOmni, memo, settlementReference = '', idempotencyKey }) {
  return request('/api/v1/admin-allocations', {
    method: 'POST',
    body: { recipientAccountNumber: String(recipientAccountNumber).trim().toUpperCase(), amountOmni: String(amountOmni), memo, settlementReference },
    idempotencyKey
  });
}

export function getAdminSupply() {
  return request('/api/v1/admin-supply');
}

export function getAdminTransactions({ limit = 25, cursor = null } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return request(`/api/v1/admin-transactions?${params.toString()}`);
}

export function getAdminAuditEvents({ limit = 25, cursor = null } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return request(`/api/v1/admin-audit?${params.toString()}`);
}

export function getAdminWalletLookup({ accountNumber }) {
  const params = new URLSearchParams({ accountNumber: String(accountNumber).trim().toUpperCase() });
  return request(`/api/v1/admin-wallet-lookup?${params.toString()}`);
}

export function adminSetWalletStatus({ accountNumber, status, reason, idempotencyKey }) {
  return request('/api/v1/admin-wallet-status', {
    method: 'POST',
    body: { accountNumber: String(accountNumber).trim().toUpperCase(), status, reason },
    idempotencyKey
  });
}

export function adminReverse({ transactionId, reason, idempotencyKey }) {
  return request('/api/v1/admin-reverse', {
    method: 'POST',
    body: { transactionId, reason },
    idempotencyKey
  });
}

/* A seller edits their own details. Any real change returns the account to pending until an
   administrator approves it again. */
export function updateSellerDetails(changes) {
  return request('/api/v1/seller-details', { method: 'POST', body: changes });
}

/* Blocks (or unblocks) a member account. Blocking freezes the wallet and disables sign-in; nothing
   is deleted, and unblocking restores access. */
export function adminBlockAccount({ uid, blocked, reason }) {
  return request('/api/v1/admin-block-account', { method: 'POST', body: { uid, blocked: !!blocked, reason } });
}

/* Adds Omni to the treasury (the supply can grow over time). */
export function adminIncreaseSupply({ amountOmni, reason, idempotencyKey }) {
  return request('/api/v1/admin-increase-supply', {
    method: 'POST',
    body: { amountOmni: String(amountOmni), reason },
    idempotencyKey
  });
}

/* Maps a backend error code to a safe, specific user-facing message. */
export function economyErrorMessage(error) {
  const messages = {
    INSUFFICIENT_FUNDS: 'There is not enough Omni available for this action.',
    FROZEN_WALLET: 'That wallet is frozen, so this action cannot go ahead.',
    TREASURY_SHORTAGE: 'The treasury does not have enough Omni left for that allocation.',
    MEMBER_NOT_ELIGIBLE: 'That account cannot take part yet (sellers must be approved first).',
    MEMBER_NOT_FOUND: 'No TASARA member matches that account number.',
    SELF_TRANSFER: 'You cannot send Omni to your own account.',
    INVALID_AMOUNT: 'Enter an amount greater than zero with no more than three decimal places (0.001 Omni).',
    INVALID_ACCOUNT_NUMBER: 'Enter a valid 8-character TASARA account code beginning with a letter.',
    WALLET_NOT_FOUND: 'That member does not have a wallet yet, so there is nothing to freeze.',
    INVALID_MEMO: 'Please complete the memo field (it is required for auditing).',
    IDEMPOTENCY_CONFLICT: 'This request was already submitted with different details. Start a new action instead of retrying.',
    DUPLICATE_REVERSAL: 'That transaction has already been reversed once.',
    NON_REVERSIBLE_TRANSACTION: 'Supply records and reversals themselves cannot be reversed.',
    ECONOMY_NOT_INITIALISED: 'The Omni wallet is not live yet. Please try again later.',
    ADMIN_REQUIRED: 'Administrator access is required for this action.',
    ACCOUNT_BLOCKED: 'This TASARA account has been blocked. Please contact TASARA support.',
    ACCOUNT_CLOSED: 'This TASARA account has been closed.'
  };
  if (error && error.retryable) return error.message;
  return (error && messages[error.code]) || (error && error.message) || 'Something went wrong. Please try again.';
}
