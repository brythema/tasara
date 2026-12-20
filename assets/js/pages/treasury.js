/* TASARA treasury — overview, allocations, member-wallet
   lookup with freeze controls, system-wide transactions and the audit trail.

   Every action talks to the /api/v1 backend through economy-api.js. Nothing
   here writes to Firestore financial collections. Each mutation is confirmed
   by the administrator and submitted with an Idempotency-Key that is kept for
   retries, so a retry can never post twice. */
import { getFirebaseServices } from '../firebase/firebase-client.js';
import { observeAuth, getCurrentProfile, hasCurrentLegalAcceptance, logout } from '../firebase/auth.js';
import { ROLES } from '../firebase/constants.js';
import {
  getAdminSupply,
  getAdminTransactions,
  getAdminAuditEvents,
  getAdminWalletLookup,
  adminAllocate,
  adminSetWalletStatus,
  adminIncreaseSupply,
  adminReverse,
  createIdempotencyKey,
  economyErrorMessage
} from '../economy/economy-api.js';
import {
  MASKED_AMOUNT,
  formatOmni,
  parseOmniInput,
  canonicalOmniInput,
  formatAccountNumber,
  formatDateTime,
  onReady,
  createToaster,
  copyText,
  trapDialogKeys,
  downloadCsv
} from '../economy/wallet-core.js';

const PAGE_SIZE = 25;
const TREASURY_ID = '_treasury';
const REVERSIBLE_TYPES = ['ADMIN_ALLOCATION', 'MEMBER_TRANSFER'];

const TYPE_LABELS = {
  SUPPLY: 'New Omni issued',
  ADMIN_ALLOCATION: 'Allocation',
  MEMBER_TRANSFER: 'Member transfer',
  REVERSAL: 'Reversal'
};
const AUDIT_LABELS = {
  SUPPLY_ISSUED: 'New Omni issued',
  ADMIN_ALLOCATION_POSTED: 'Allocation posted',
  MEMBER_TRANSFER_POSTED: 'Member transfer posted',
  TRANSACTION_REVERSED: 'Transaction reversed',
  WALLET_FROZEN: 'Wallet frozen',
  WALLET_UNFROZEN: 'Wallet unfrozen',
  ACCOUNT_BLOCKED: 'Account blocked',
  ACCOUNT_UNBLOCKED: 'Account unblocked',
  SELLER_APPLICATION_APPROVED: 'Merchant Steward approved',
  SELLER_APPLICATION_REJECTED: 'Merchant Steward rejected',
  KYC_DOCUMENT_VIEWED: 'ID document viewed',
  SELLER_DETAILS_EDITED: 'Seller edited details'
};
const ROLE_LABELS = { buyer: 'System Participant', seller: 'Merchant Steward', admin: 'Administrator' };
const VIEWS = ['overview', 'allocate', 'members', 'activity', 'audit'];
const TITLES = {
  overview: ['The Omni treasury, in one place.', 'Monitor supply, allocate Omni, manage member wallets and review every recorded action.'],
  allocate: ['Allocate Omni with care.', 'Confirm the recipient, amount and recorded terms before anything is posted.'],
  members: ['Member wallets, on demand.', 'Look up a wallet by account number, review its status and freeze or unfreeze it.'],
  activity: ['Every transaction, in view.', 'Review every allocation, transfer and reversal ever recorded.'],
  audit: ['A complete audit trail.', 'Review server-recorded financial and account actions, newest first.']
};

const state = {
  services: null,
  profile: null,
  supply: null,
  transactions: [],
  txCursor: null,
  filter: 'all',
  search: '',
  audit: [],
  auditCursor: null,
  auditLoaded: false,
  member: null,
  allocation: null,
  action: null,
  amountsVisible: true,
  balanceKey: null,
  activeView: 'overview',
  loading: false,
  loadingMore: false,
  modalReturnFocus: null
};

const $ = id => document.getElementById(id);
const showToast = createToaster(document.getElementById('walletToast'));
const money = value => (state.amountsVisible ? formatOmni(value) : MASKED_AMOUNT);
const formatCount = value => new Intl.NumberFormat('en-GB').format(Number(value || 0));

/* ---------- small helpers ---------- */

function setHidden(id, hidden) { const el = $(id); if (el) el.hidden = hidden; }
function typeLabel(type) { return TYPE_LABELS[type] || 'Transaction'; }
function holderLabel(id) { return id === TREASURY_ID ? 'TASARA treasury' : (id ? 'Member wallet' : '—'); }

function readAmountPreference(uid) {
  state.balanceKey = `tasara-treasury-amounts:${uid}`;
  try { return sessionStorage.getItem(state.balanceKey) !== 'hidden'; } catch (_) { return true; }
}
function saveAmountPreference() {
  if (!state.balanceKey) return;
  try { sessionStorage.setItem(state.balanceKey, state.amountsVisible ? 'visible' : 'hidden'); } catch (_) { /* in-memory only */ }
}

function showGlobalError(message) {
  $('walletGlobalErrorText').textContent = message || '';
  $('walletGlobalError').hidden = !message;
}

/* One place that turns a backend failure into the right on-page state. */
function handleLoadError(error) {
  if (error?.code === 'ECONOMY_NOT_INITIALISED') {
    $('walletLoading').hidden = true;
    $('walletViews').hidden = true;
    $('walletUninitialised').hidden = false;
    return;
  }
  showGlobalError(economyErrorMessage(error));
}

function showFieldError(id, message) {
  const box = $(id);
  if (!box) return;
  box.textContent = message || '';
  box.hidden = !message;
}

function walletActionErrorMessage(error) {
  return economyErrorMessage(error) + (error?.retryable ? ' Retrying uses the same reference and will not post twice.' : '');
}

/* ---------- navigation ---------- */

function showScreen(name) {
  const view = VIEWS.includes(name) ? name : 'overview';
  state.activeView = view;
  document.querySelector('.wallet-page-heading').hidden = view !== 'overview';
  document.querySelectorAll('.wallet-view').forEach(section => {
    const active = section.id === `walletView${view[0].toUpperCase()}${view.slice(1)}`;
    section.classList.toggle('is-active', active);
    section.setAttribute('aria-hidden', String(!active));
  });
  document.querySelectorAll('.wallet-nav-item[data-wallet-view], .wallet-mobile-nav [data-wallet-view]').forEach(button => {
    const active = button.dataset.walletView === view;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  $('walletPageTitle').textContent = TITLES[view][0];
  $('walletPageSubtitle').textContent = TITLES[view][1];
  if (view === 'allocate') $('allocAccount').focus({ preventScroll: true });
  if (view === 'members') $('lookupAccount').focus({ preventScroll: true });
  if (view === 'audit' && !state.auditLoaded) loadAudit({ reset: true });
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ---------- overview ---------- */

function renderSupply() {
  const supply = state.supply;
  if (!supply) return;
  const frozen = supply.treasuryStatus === 'frozen';
  $('adminTreasury').replaceChildren(document.createTextNode(`${money(supply.treasuryUnits)} `));
  const unit = document.createElement('span');
  unit.textContent = 'OMNI';
  $('adminTreasury').append(unit);
  $('adminMaxSupply').textContent = money(supply.totalSupplyUnits);
  $('adminCirculating').textContent = money(supply.circulatingUnits);
  $('adminFunded').textContent = supply.fundedWalletCountCapped
    ? `${formatCount(supply.fundedWalletCount)}+`
    : formatCount(supply.fundedWalletCount);
  $('adminFundedNote').textContent = supply.fundedWalletCountCapped
    ? 'Count is capped on this page; totals always come from the transaction records.'
    : 'Member wallets holding Omni';
  const share = supply.totalSupplyUnits > 0 ? (supply.circulatingUnits / supply.totalSupplyUnits) * 100 : 0;
  $('adminShare').textContent = `${share.toFixed(share >= 10 || share === 0 ? 0 : 1)}%`;
  $('adminShareBar').style.width = `${Math.min(100, Math.max(0, share))}%`;
  $('adminSupplyEquation').textContent = state.amountsVisible
    ? `${formatOmni(supply.treasuryUnits)} + ${formatOmni(supply.circulatingUnits)} = ${formatOmni(supply.totalSupplyUnits)}`
    : MASKED_AMOUNT;
  $('adminTreasuryStatus').textContent = frozen ? 'Treasury frozen' : 'Treasury active';
  $('adminTreasuryStatus').classList.toggle('is-frozen', frozen);
  $('allocTreasuryBalance').textContent = `${money(supply.treasuryUnits)} OMNI`;
  const toggle = $('toggleBalance');
  toggle.setAttribute('aria-pressed', String(!state.amountsVisible));
  toggle.setAttribute('aria-label', state.amountsVisible ? 'Hide amounts' : 'Show amounts');
  $('walletViews').hidden = false;
  $('walletLoading').hidden = true;
  $('walletUninitialised').hidden = true;
}

function makeIcon(kind) {
  const wrap = document.createElement('span');
  wrap.className = `wallet-tx-icon ${kind === 'REVERSAL' ? 'is-debit' : 'is-credit'}`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const d = kind === 'REVERSAL' ? 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'
    : kind === 'MEMBER_TRANSFER' ? 'M7 7h13m-4-4 4 4-4 4M17 17H4m4 4-4-4 4-4'
    : 'M7 17 17 7M7 7h10v10';
  path.setAttribute('d', d);
  svg.append(path);
  wrap.append(svg);
  return wrap;
}

function transactionTitle(item) {
  const base = typeLabel(item.type);
  if (item.recipientAccountNumber) return `${base} to account ${formatAccountNumber(item.recipientAccountNumber)}`;
  if (item.type === 'REVERSAL' && item.reversalOfTransactionId) return `${base} of ${String(item.reversalOfTransactionId).slice(0, 14)}…`;
  return base;
}

function makeRecentItem(item) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'wallet-recent-item';
  row.setAttribute('aria-label', `${transactionTitle(item)}, ${state.amountsVisible ? `${formatOmni(item.amountUnits)} Omni` : 'amount hidden'}. View details.`);
  row.append(makeIcon(item.type));
  const copy = document.createElement('span');
  copy.className = 'wallet-tx-copy';
  const title = document.createElement('span');
  title.className = 'wallet-tx-title';
  title.textContent = transactionTitle(item);
  const date = document.createElement('span');
  date.className = 'wallet-tx-date';
  date.textContent = formatDateTime(item.createdAt);
  copy.append(title, date);
  const amount = document.createElement('span');
  amount.className = 'wallet-tx-amount';
  amount.textContent = money(item.amountUnits);
  row.append(copy, amount);
  row.addEventListener('click', () => openTransaction(item));
  return row;
}

function renderRecent() {
  const host = $('adminRecentList');
  const recent = state.transactions.slice(0, 5);
  if (!recent.length) {
    host.innerHTML = '<div class="wallet-empty-inline">No transactions have been posted yet. Allocations, transfers and reversals will appear here.</div>';
    return;
  }
  host.replaceChildren(...recent.map(makeRecentItem));
}

/* ---------- transactions ---------- */

function filteredTransactions() {
  const query = state.search.toLowerCase();
  return state.transactions.filter(item => {
    if (state.filter !== 'all' && item.type !== state.filter) return false;
    if (!query) return true;
    const haystack = [item.transactionId, typeLabel(item.type), item.memo, item.settlementReference, item.recipientAccountNumber, item.reversalOfTransactionId].join(' ').toLowerCase();
    return haystack.includes(query);
  });
}

function makeHistoryRow(item) {
  const row = document.createElement('div');
  row.className = 'wallet-history-row';
  const cp = document.createElement('div');
  cp.className = 'wallet-history-counterparty';
  const identity = document.createElement('div');
  identity.className = 'wallet-tx-copy';
  const title = document.createElement('span');
  title.className = 'wallet-tx-title';
  title.textContent = transactionTitle(item);
  const date = document.createElement('span');
  date.className = 'wallet-tx-date';
  date.textContent = formatDateTime(item.createdAt);
  identity.append(title, date);
  cp.append(makeIcon(item.type), identity);
  const reference = document.createElement('div');
  reference.className = 'wallet-history-reference';
  reference.textContent = item.transactionId;
  const amount = document.createElement('div');
  amount.className = 'wallet-history-amount';
  amount.textContent = `${money(item.amountUnits)} OMNI`;
  const status = document.createElement('span');
  status.className = 'wallet-history-status';
  status.textContent = item.status === 'POSTED' ? 'Recorded' : (item.status || 'Recorded');
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'wallet-history-open';
  open.textContent = 'Details';
  open.addEventListener('click', () => openTransaction(item));
  row.append(cp, reference, amount, status, open);
  return row;
}

function renderActivity() {
  const host = $('walletHistoryList');
  const filtered = filteredTransactions();
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'wallet-empty-inline';
    empty.textContent = state.search || state.filter !== 'all'
      ? (state.txCursor ? 'No match in the records loaded so far. Load older transactions to search further.' : 'No transactions match your search or selected filter.')
      : 'No transactions have been posted yet.';
    host.replaceChildren(empty);
  } else {
    host.replaceChildren(...filtered.map(makeHistoryRow));
  }
  $('historyCount').textContent = `Showing ${filtered.length} matching of ${state.transactions.length} loaded records`;
  $('loadMoreBtn').hidden = !state.txCursor;
  $('loadMoreBtn').disabled = state.loadingMore;
  $('loadMoreBtn').textContent = state.loadingMore ? 'Loading…' : 'Load older transactions ↓';
}

async function loadTransactions({ reset = false } = {}) {
  const page = await getAdminTransactions({ limit: PAGE_SIZE, cursor: reset ? null : state.txCursor });
  const known = new Set(reset ? [] : state.transactions.map(item => item.transactionId));
  const fresh = (page.items || []).filter(item => !known.has(item.transactionId));
  state.transactions = reset ? fresh : state.transactions.concat(fresh);
  state.txCursor = page.nextCursor || null;
  renderRecent();
  renderActivity();
}

function exportTransactions() {
  if (!state.transactions.length) return showToast('There are no loaded transaction records to export.', true);
  const columns = ['Reference', 'Type', 'Status', 'Amount (Omni)', 'From', 'To', 'Recipient account', 'Memo', 'Settlement reference', 'Reversal of', 'Date'];
  const rows = state.transactions.map(item => [
    item.transactionId, typeLabel(item.type), item.status, Number(item.amountUnits) / 1000, holderLabel(item.fromAccountId), holderLabel(item.toAccountId),
    item.recipientAccountNumber ? formatAccountNumber(item.recipientAccountNumber) : '', item.memo, item.settlementReference, item.reversalOfTransactionId, item.createdAt
  ]);
  downloadCsv('tasara-omni-transactions.csv', columns, rows);
  showToast('Loaded transaction records exported.');
}

/* ---------- audit ---------- */

function makeAuditRow(item) {
  const row = document.createElement('div');
  row.className = 'wallet-audit-row';
  const main = document.createElement('div');
  const title = document.createElement('span');
  title.className = 'wallet-tx-title';
  title.textContent = AUDIT_LABELS[item.action] || String(item.action || 'Recorded action').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());
  const meta = document.createElement('span');
  meta.className = 'wallet-tx-date';
  meta.textContent = [formatDateTime(item.createdAt), item.actorUid ? `by ${item.actorUid}` : '', item.targetUid ? `target ${item.targetUid}` : ''].filter(Boolean).join(' · ');
  main.append(title, meta);
  if (item.transactionId) {
    const tx = document.createElement('div');
    tx.className = 'wallet-audit-detail';
    tx.textContent = `Transaction: ${item.transactionId}`;
    main.append(tx);
  }
  if (item.detail) {
    const detail = document.createElement('div');
    detail.className = 'wallet-audit-detail';
    detail.textContent = item.detail;
    main.append(detail);
  }
  const id = document.createElement('div');
  id.className = 'wallet-audit-id';
  id.textContent = item.id;
  row.append(main, id);
  return row;
}

function renderAudit() {
  const host = $('auditList');
  if (!state.audit.length) {
    host.innerHTML = '<div class="wallet-empty-inline">No audit events have been recorded yet.</div>';
  } else {
    host.replaceChildren(...state.audit.map(makeAuditRow));
  }
  $('auditCount').textContent = `${state.audit.length} event${state.audit.length === 1 ? '' : 's'} loaded`;
  $('auditMoreBtn').hidden = !state.auditCursor;
  $('auditMoreBtn').disabled = state.loadingMore;
  $('auditMoreBtn').textContent = state.loadingMore ? 'Loading…' : 'Load older events ↓';
}

async function loadAudit({ reset = false } = {}) {
  if (state.loadingMore) return;
  if (!reset) { state.loadingMore = true; renderAudit(); }
  try {
    const page = await getAdminAuditEvents({ limit: PAGE_SIZE, cursor: reset ? null : state.auditCursor });
    const known = new Set(reset ? [] : state.audit.map(item => item.id));
    const fresh = (page.items || []).filter(item => !known.has(item.id));
    state.audit = reset ? fresh : state.audit.concat(fresh);
    state.auditCursor = page.nextCursor || null;
    state.auditLoaded = true;
    showGlobalError('');
  } catch (error) {
    showGlobalError(economyErrorMessage(error));
    $('auditList').innerHTML = '<div class="wallet-empty-inline">The audit trail could not be loaded. Try again.</div>';
  } finally {
    state.loadingMore = false;
    if (state.auditLoaded) renderAudit();
  }
}

/* ---------- full load ---------- */

async function loadAll() {
  if (state.loading) return;
  state.loading = true;
  $('walletRefreshBtn').disabled = true;
  $('walletRefreshBtn').setAttribute('aria-busy', 'true');
  $('walletRefreshBtn').classList.add('is-refreshing');
  showGlobalError('');
  if (!state.supply) $('walletLoading').hidden = false;
  try {
    const payload = await getAdminSupply();
    state.supply = payload.supply;
    renderSupply();
    await loadTransactions({ reset: true });
    if (state.auditLoaded || state.activeView === 'audit') await loadAudit({ reset: true });
  } catch (error) {
    handleLoadError(error);
    if (!state.supply) $('walletLoading').hidden = true;
  } finally {
    state.loading = false;
    $('walletRefreshBtn').disabled = false;
    $('walletRefreshBtn').removeAttribute('aria-busy');
    $('walletRefreshBtn').classList.remove('is-refreshing');
  }
}

/* ---------- dialogs ---------- */

function rememberFocus() {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.modalReturnFocus = active && active.getClientRects().length ? active : $('toggleBalance');
  document.body.classList.add('wallet-modal-open');
}
function restoreFocus() {
  const anyOpen = !$('transactionModal').hidden || !$('actionModal').hidden;
  if (!anyOpen) document.body.classList.remove('wallet-modal-open');
  const target = state.modalReturnFocus?.isConnected && state.modalReturnFocus.getClientRects().length ? state.modalReturnFocus : $('toggleBalance');
  target?.focus();
  state.modalReturnFocus = null;
}

function detailLine(label, value) {
  const line = document.createElement('div');
  line.className = 'wallet-modal-detail-line';
  const key = document.createElement('span');
  key.textContent = label;
  const val = document.createElement('strong');
  val.textContent = String(value ?? '—') || '—';
  line.append(key, val);
  return line;
}

function amountBlock(label, value) {
  const wrap = document.createElement('div');
  wrap.className = 'wallet-modal-amount';
  const key = document.createElement('span');
  key.textContent = label;
  const val = document.createElement('strong');
  val.textContent = `${money(value)} OMNI`;
  wrap.append(key, val);
  return wrap;
}

function copyButton(reference) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'wallet-copy-reference';
  button.textContent = 'Copy transaction reference';
  button.addEventListener('click', async () => {
    const copied = await copyText(reference);
    showToast(copied ? 'Transaction reference copied.' : `Reference: ${reference}`, !copied);
  });
  return button;
}

function openDetailModal(title, nodes) {
  $('transactionModalTitle').textContent = title;
  $('transactionDetailContent').replaceChildren(...nodes);
  rememberFocus();
  $('transactionModal').hidden = false;
  $('closeTransactionModal').focus();
}
function closeDetailModal() {
  if ($('transactionModal').hidden) return;
  $('transactionModal').hidden = true;
  restoreFocus();
}

function openTransaction(item) {
  const nodes = [amountBlock(typeLabel(item.type).toUpperCase(), item.amountUnits)];
  nodes.push(detailLine('Transaction reference', item.transactionId));
  nodes.push(detailLine('Type', typeLabel(item.type)));
  nodes.push(detailLine('Status', item.status === 'POSTED' ? 'Completed' : item.status));
  nodes.push(detailLine('Date and time', formatDateTime(item.createdAt)));
  nodes.push(detailLine('From', holderLabel(item.fromAccountId)));
  nodes.push(detailLine('To', item.recipientAccountNumber ? `Account ${formatAccountNumber(item.recipientAccountNumber)}` : holderLabel(item.toAccountId)));
  nodes.push(detailLine('Memo', item.memo || '—'));
  if (item.settlementReference) nodes.push(detailLine('Settlement reference', item.settlementReference));
  if (item.reversalOfTransactionId) nodes.push(detailLine('Reversal of', item.reversalOfTransactionId));
  if (item.actorUid) nodes.push(detailLine('Recorded by', item.actorUid));
  nodes.push(copyButton(item.transactionId));
  if (REVERSIBLE_TYPES.includes(item.type)) {
    const reverse = document.createElement('button');
    reverse.type = 'button';
    reverse.className = 'btn btn-primary wallet-btn-danger wallet-modal-reverse';
    reverse.textContent = 'Reverse this transaction';
    reverse.addEventListener('click', () => {
      closeDetailModal();
      openReversal(item);
    });
    nodes.push(reverse);
  }
  openDetailModal(typeLabel(item.type), nodes);
}

function openLedgerEntry(entry) {
  const incoming = String(entry.direction || '').toUpperCase() === 'CREDIT';
  const nodes = [amountBlock(incoming ? 'CREDITED TO WALLET' : 'DEBITED FROM WALLET', entry.amountUnits)];
  nodes.push(detailLine('Transaction reference', entry.transactionId));
  nodes.push(detailLine('Type', typeLabel(entry.type)));
  nodes.push(detailLine('Direction', incoming ? 'Credit' : 'Debit'));
  nodes.push(detailLine('Counterparty', entry.counterpartyName || (entry.type === 'ADMIN_ALLOCATION' ? 'TASARA treasury' : '—')));
  nodes.push(detailLine('Counterparty account', entry.counterpartyAccountNumber ? formatAccountNumber(entry.counterpartyAccountNumber) : '—'));
  nodes.push(detailLine('Date and time', formatDateTime(entry.createdAt)));
  nodes.push(detailLine('Balance after', `${money(entry.balanceAfterUnits)} OMNI`));
  nodes.push(detailLine('Memo', entry.memo || '—'));
  nodes.push(copyButton(entry.transactionId));
  openDetailModal(incoming ? 'Omni credited' : 'Omni debited', nodes);
}

/* Generic confirmation dialog. `onConfirm(reason)` throws to keep it open. */
function openAction({ eyebrow, title, body, summary = [], needsReason = false, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  $('actionModalEyebrow').textContent = eyebrow;
  $('actionModalTitle').textContent = title;
  $('actionModalBody').textContent = body;
  $('actionModalSummary').replaceChildren(...summary.map(([k, v]) => detailLine(k, v)));
  $('actionReasonField').hidden = !needsReason;
  $('actionReason').value = '';
  showFieldError('actionModalError', '');
  const confirm = $('actionConfirmBtn');
  confirm.textContent = confirmLabel;
  confirm.disabled = false;
  confirm.classList.toggle('wallet-btn-danger', danger);
  state.action = { onConfirm, needsReason, confirmLabel };
  rememberFocus();
  $('actionModal').hidden = false;
  (needsReason ? $('actionReason') : $('actionCancelBtn')).focus();
}
function closeActionModal() {
  if ($('actionModal').hidden) return;
  $('actionModal').hidden = true;
  state.action = null;
  restoreFocus();
}
async function confirmAction() {
  const action = state.action;
  if (!action) return;
  const reason = $('actionReason').value.trim();
  if (action.needsReason && !reason) return showFieldError('actionModalError', 'A reason is required. It is recorded in the audit trail.');
  const button = $('actionConfirmBtn');
  button.disabled = true;
  button.textContent = 'Working…';
  showFieldError('actionModalError', '');
  try {
    await action.onConfirm(reason);
    closeActionModal();
  } catch (error) {
    showFieldError('actionModalError', walletActionErrorMessage(error));
    button.disabled = false;
    button.textContent = error?.retryable ? 'Retry' : action.confirmLabel;
  }
}

function handleDialogKeys(event) {
  if (!$('actionModal').hidden) return trapDialogKeys(event, $('actionModal'), closeActionModal);
  if (!$('transactionModal').hidden) return trapDialogKeys(event, $('transactionModal'), closeDetailModal);
}

/* ---------- reversal ---------- */

function openReversal(item) {
  const key = createIdempotencyKey();
  openAction({
    eyebrow: 'REVERSE TRANSACTION',
    title: 'Reverse this transaction?',
    body: 'A new linked reversal record will move the Omni back to its original owner. If that Omni has already been spent, the reversal is refused and the wallet should be frozen for review instead.',
    summary: [['Reference', item.transactionId], ['Type', typeLabel(item.type)], ['Amount', `${money(item.amountUnits)} OMNI`]],
    needsReason: true,
    confirmLabel: 'Reverse transaction',
    danger: true,
    onConfirm: async reason => {
      const result = await adminReverse({ transactionId: item.transactionId, reason, idempotencyKey: key });
      showToast(`Reversal posted — reference ${result?.receipt?.transactionId || 'recorded'}.`);
      await loadAll();
      if (state.member) await refreshMember();
    }
  });
}

/* ---------- increase supply ---------- */

function startSupplyIncrease() {
  showFieldError('supplyError', '');
  let amountOmni;
  let amountUnits;
  try {
    const raw = $('supplyAmount').value.trim();
    amountUnits = parseOmniInput(raw);
    amountOmni = canonicalOmniInput(raw);
  } catch (error) {
    return showFieldError('supplyError', error.message || 'Enter a valid amount.');
  }
  const note = $('supplyReason').value.trim();
  if (!note) return showFieldError('supplyError', 'Please add a short reason for the audit trail.');
  const key = createIdempotencyKey();
  openAction({
    eyebrow: 'INCREASE SUPPLY',
    title: 'Create new Omni?',
    body: 'The new Omni is added to the treasury and the total supply grows by the same amount. It is recorded permanently.',
    summary: [['New Omni', `${money(amountUnits)} OMNI`], ['Reason', note]],
    confirmLabel: 'Create Omni',
    onConfirm: async () => {
      await adminIncreaseSupply({ amountOmni, reason: note, idempotencyKey: key });
      $('supplyForm').reset();
      showToast(`${money(amountUnits)} Omni added to the treasury.`);
      await loadAll();
    }
  });
}

/* ---------- allocation ---------- */

function resetAllocation() {
  state.allocation = null;
  $('allocForm').reset();
  $('allocForm').querySelectorAll('input').forEach(input => { input.disabled = false; });
  $('allocConfirm').hidden = true;
  $('allocReviewActions').hidden = false;
  showFieldError('allocError', '');
  $('allocConfirmBtn').disabled = false;
  $('allocConfirmBtn').textContent = 'Confirm and allocate';
}

function readAllocationForm() {
  const accountRaw = $('allocAccount').value.trim();
  const amountRaw = $('allocAmount').value.trim();
  const memo = $('allocMemo').value.trim();
  const settlementReference = $('allocReference').value.trim();
  const recipientAccountNumber = accountRaw.toUpperCase();
  if (!/^[A-Z][A-Z0-9]{7}$/.test(recipientAccountNumber)) throw new Error('Enter the recipient’s 8-character TASARA account code.');
  const amountUnits = parseOmniInput(amountRaw);
  const amountOmni = canonicalOmniInput(amountRaw);
  if (amountUnits === null || !amountOmni) throw new Error('Enter an amount greater than zero using up to three decimal places (minimum 0.001 Omni).');
  if (state.supply && amountUnits > Number(state.supply.treasuryUnits)) throw new Error('The treasury does not have enough Omni for this allocation.');
  if (!memo) throw new Error('A memo is required so this allocation can be audited.');
  if (memo.length > 200 || settlementReference.length > 200) throw new Error('The memo and settlement reference must each be 200 characters or fewer.');
  return { recipientAccountNumber, amountOmni, amountUnits, memo, settlementReference };
}

async function reviewAllocation() {
  showFieldError('allocError', '');
  const submit = $('allocForm').querySelector('button[type="submit"]');
  let draft;
  try { draft = readAllocationForm(); } catch (error) { return showFieldError('allocError', error.message); }
  submit.disabled = true;
  submit.textContent = 'Checking recipient…';
  try {
    const lookup = await getAdminWalletLookup({ accountNumber: draft.recipientAccountNumber });
    if (!lookup.member.eligible) {
      throw new Error(lookup.member.role === 'seller'
        ? 'This Merchant Steward is not approved, so the wallet cannot receive Omni yet.'
        : 'This account is not an eligible TASARA member wallet.');
    }
    if (lookup.wallet.status === 'frozen') throw new Error('This wallet is frozen. Unfreeze it before allocating Omni.');
    state.allocation = { ...draft, idempotencyKey: createIdempotencyKey() };
    $('allocConfirmRecipient').textContent = `${lookup.member.name || 'TASARA member'} · ${ROLE_LABELS[lookup.member.role] || 'Member'}`;
    $('allocConfirmAccount').textContent = formatAccountNumber(draft.recipientAccountNumber);
    $('allocConfirmAmount').textContent = `${formatOmni(draft.amountUnits)} OMNI`;
    $('allocConfirmMemo').textContent = draft.memo;
    $('allocForm').querySelectorAll('input').forEach(input => { input.disabled = true; });
    $('allocReviewActions').hidden = true;
    $('allocConfirm').hidden = false;
  } catch (error) {
    showFieldError('allocError', error.code ? walletActionErrorMessage(error) : error.message);
  } finally {
    submit.disabled = false;
    submit.innerHTML = 'Review allocation <span>→</span>';
  }
}

async function confirmAllocation() {
  const draft = state.allocation;
  if (!draft) return;
  const button = $('allocConfirmBtn');
  button.disabled = true;
  button.textContent = 'Posting…';
  showFieldError('allocError', '');
  try {
    const { idempotencyKey, ...payload } = draft;
    const result = await adminAllocate({ ...payload, idempotencyKey });
    const receipt = result?.receipt || {};
    resetAllocation();
    await loadAll();
    showScreen('overview');
    const nodes = [amountBlock('ALLOCATED', payload.amountUnits)];
    nodes.push(detailLine('Transaction reference', receipt.transactionId || 'Recorded'));
    nodes.push(detailLine('Recipient account', formatAccountNumber(payload.recipientAccountNumber)));
    nodes.push(detailLine('Memo', payload.memo));
    nodes.push(detailLine('Status', 'Completed'));
    if (receipt.transactionId) nodes.push(copyButton(receipt.transactionId));
    openDetailModal('Allocation posted', nodes);
  } catch (error) {
    // The idempotency key is kept so a retry returns the original receipt.
    button.disabled = false;
    button.textContent = error?.retryable ? 'Retry same allocation' : 'Try again';
    showFieldError('allocError', walletActionErrorMessage(error));
  }
}

/* ---------- member wallets ---------- */

function renderMember() {
  const data = state.member;
  if (!data) return;
  const { member, wallet } = data;
  const frozen = wallet.status === 'frozen';
  $('lookupResult').hidden = false;
  $('memberRole').textContent = (ROLE_LABELS[member.role] || 'Member').toUpperCase();
  $('memberName').textContent = member.name || 'TASARA member';
  $('memberAccount').textContent = formatAccountNumber(member.accountNumber);
  $('memberBalance').textContent = `${money(wallet.balanceUnits)} OMNI`;
  $('memberEligibility').textContent = member.eligible
    ? 'Eligible'
    : (member.role === 'seller' ? `Not eligible — application ${member.sellerStatus || 'not approved'}` : 'Not eligible');
  $('memberWalletState').textContent = wallet.exists ? (frozen ? 'Frozen' : 'Active') : 'No wallet yet';
  const chip = $('memberWalletChip');
  chip.textContent = !wallet.exists ? 'No wallet yet' : (frozen ? 'Wallet frozen' : 'Active wallet');
  chip.classList.toggle('is-frozen', frozen);
  const freeze = $('memberFreezeBtn');
  freeze.textContent = frozen ? 'Unfreeze wallet' : 'Freeze wallet';
  freeze.disabled = !wallet.exists;
  $('memberAllocateBtn').disabled = !member.eligible || frozen;
  $('memberFreezeNote').textContent = !wallet.exists
    ? 'This member has no wallet yet. It is created by the first allocation or transfer, so there is nothing to freeze.'
    : frozen
      ? 'This wallet is frozen: it cannot send Omni or receive new allocations. The balance is unchanged.'
      : 'Freezing blocks outgoing transfers and new allocations. The balance is never changed.';
  const host = $('memberRecentList');
  if (!data.recent.length) {
    host.innerHTML = '<div class="wallet-empty-inline">This wallet has no recorded activity yet.</div>';
  } else {
    host.replaceChildren(...data.recent.map(entry => {
      const incoming = String(entry.direction || '').toUpperCase() === 'CREDIT';
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'wallet-recent-item';
      row.setAttribute('aria-label', `${typeLabel(entry.type)}, ${incoming ? 'credit' : 'debit'}. View details.`);
      const icon = document.createElement('span');
      icon.className = `wallet-tx-icon ${incoming ? 'is-credit' : 'is-debit'}`;
      icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${incoming ? 'M12 4v15m-6-6 6 6 6-6' : 'M12 20V5m-6 6 6-6 6 6'}"/></svg>`;
      const copy = document.createElement('span');
      copy.className = 'wallet-tx-copy';
      const title = document.createElement('span');
      title.className = 'wallet-tx-title';
      title.textContent = `${typeLabel(entry.type)}${entry.counterpartyName ? ` · ${entry.counterpartyName}${entry.counterpartyAccountNumber ? ` (${formatAccountNumber(entry.counterpartyAccountNumber)})` : ''}` : ''}`;
      const date = document.createElement('span');
      date.className = 'wallet-tx-date';
      date.textContent = formatDateTime(entry.createdAt);
      copy.append(title, date);
      const amount = document.createElement('span');
      amount.className = `wallet-tx-amount ${incoming ? 'is-credit' : 'is-debit'}`;
      amount.textContent = `${incoming ? '+' : '−'}${money(entry.amountUnits)}`;
      row.append(icon, copy, amount);
      row.addEventListener('click', () => openLedgerEntry(entry));
      return row;
    }));
  }
}

async function lookupMember(accountNumber) {
  const button = $('lookupBtn');
  showFieldError('lookupError', '');
  button.disabled = true;
  button.textContent = 'Looking up…';
  try {
    state.member = await getAdminWalletLookup({ accountNumber });
    renderMember();
  } catch (error) {
    state.member = null;
    $('lookupResult').hidden = true;
    showFieldError('lookupError', walletActionErrorMessage(error));
  } finally {
    button.disabled = false;
    button.textContent = 'Look up wallet';
  }
}

async function refreshMember() {
  if (!state.member) return;
  try {
    state.member = await getAdminWalletLookup({ accountNumber: state.member.member.accountNumber });
    renderMember();
  } catch (_) { /* the lookup panel keeps its last result */ }
}

function submitLookup() {
  const raw = $('lookupAccount').value.trim();
  const code = raw.toUpperCase();
  if (!/^[A-Z][A-Z0-9]{7}$/.test(code)) {
    return showFieldError('lookupError', 'Enter an 8-character TASARA account code beginning with a letter.');
  }
  lookupMember(code);
}

function startFreezeToggle() {
  const data = state.member;
  if (!data || !data.wallet.exists) return;
  const freezing = data.wallet.status !== 'frozen';
  const accountNumber = data.member.accountNumber;
  const key = createIdempotencyKey();
  openAction({
    eyebrow: freezing ? 'FREEZE WALLET' : 'UNFREEZE WALLET',
    title: freezing ? 'Freeze this wallet?' : 'Unfreeze this wallet?',
    body: freezing
      ? 'The wallet will not be able to send Omni or receive new allocations. The balance is never changed by a freeze.'
      : 'The wallet will be able to send and receive Omni again.',
    summary: [['Member', data.member.name || 'TASARA member'], ['Account number', formatAccountNumber(accountNumber)], ['Omni balance', `${money(data.wallet.balanceUnits)} OMNI`]],
    needsReason: true,
    confirmLabel: freezing ? 'Freeze wallet' : 'Unfreeze wallet',
    danger: freezing,
    onConfirm: async reason => {
      await adminSetWalletStatus({ accountNumber, status: freezing ? 'frozen' : 'active', reason, idempotencyKey: key });
      showToast(`Wallet ${freezing ? 'frozen' : 'unfrozen'} for account ${formatAccountNumber(accountNumber)}.`);
      await refreshMember();
    }
  });
}

/* ---------- boot ---------- */

function setupInteractions() {
  document.querySelectorAll('[data-wallet-view]').forEach(button => {
    button.addEventListener('click', () => showScreen(button.dataset.walletView));
  });
  $('toggleBalance').addEventListener('click', () => {
    state.amountsVisible = !state.amountsVisible;
    saveAmountPreference();
    renderSupply();
    renderRecent();
    renderActivity();
    renderMember();
  });
  $('walletRefreshBtn').addEventListener('click', async () => { await loadAll(); await refreshMember(); });
  $('walletRetryBtn').addEventListener('click', loadAll);
  $('supplyForm').addEventListener('submit', event => { event.preventDefault(); startSupplyIncrease(); });

  $('allocForm').addEventListener('submit', event => { event.preventDefault(); reviewAllocation(); });
  $('allocCancelBtn').addEventListener('click', resetAllocation);
  $('allocConfirmBtn').addEventListener('click', confirmAllocation);

  $('lookupForm').addEventListener('submit', event => { event.preventDefault(); submitLookup(); });
  $('memberFreezeBtn').addEventListener('click', startFreezeToggle);
  $('memberAllocateBtn').addEventListener('click', () => {
    if (!state.member) return;
    resetAllocation();
    $('allocAccount').value = String(state.member.member.accountNumber);
    showScreen('allocate');
    $('allocAmount').focus();
  });

  document.querySelectorAll('[data-history-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.filter = button.dataset.historyFilter;
      document.querySelectorAll('[data-history-filter]').forEach(item => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      renderActivity();
    });
  });
  $('historySearch').addEventListener('input', event => { state.search = event.target.value.trim(); renderActivity(); });
  $('loadMoreBtn').addEventListener('click', async () => {
    if (!state.txCursor || state.loadingMore) return;
    state.loadingMore = true;
    renderActivity();
    try { await loadTransactions(); } catch (error) { handleLoadError(error); } finally { state.loadingMore = false; renderActivity(); }
  });
  $('auditMoreBtn').addEventListener('click', () => { if (state.auditCursor) loadAudit(); });
  $('exportHistoryBtn').addEventListener('click', exportTransactions);

  $('closeTransactionModal').addEventListener('click', closeDetailModal);
  $('transactionModal').addEventListener('click', event => { if (event.target === $('transactionModal')) closeDetailModal(); });
  $('closeActionModal').addEventListener('click', closeActionModal);
  $('actionCancelBtn').addEventListener('click', closeActionModal);
  $('actionConfirmBtn').addEventListener('click', confirmAction);
  $('actionModal').addEventListener('click', event => { if (event.target === $('actionModal')) closeActionModal(); });
  $('actionReason').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); confirmAction(); } });
  document.addEventListener('keydown', handleDialogKeys);
}

onReady(() => {
  try {
    state.services = getFirebaseServices();
    setupInteractions();
    observeAuth(state.services, async user => {
      if (!user) return window.location.replace('login.html');
      try {
        const profile = await getCurrentProfile(state.services);
        if (!profile) return window.location.replace('login.html');
        if (profile.role !== ROLES.ADMIN) {
          return window.location.replace([ROLES.BUYER, ROLES.SELLER].includes(profile.role) ? 'wallet.html' : 'login.html');
        }
        if (!hasCurrentLegalAcceptance(profile)) return window.location.replace('accept-terms.html');
        state.profile = profile;
        state.amountsVisible = readAmountPreference(user.uid);
        $('walletMemberName').textContent = (profile.name || 'Administrator').split(' ')[0];
        await loadAll();
        showScreen('overview');
      } catch (error) {
        showGlobalError(error.message || 'The treasury could not be loaded. Please sign in again.');
        $('walletLoading').hidden = true;
      }
    });
  } catch (error) {
    showGlobalError(error.message || 'TASARA services are not available.');
    $('walletLoading').hidden = true;
  }
});
