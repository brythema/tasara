import { getFirebaseServices } from '../firebase/firebase-client.js';
import { observeAuth, getCurrentProfile, hasCurrentLegalAcceptance } from '../firebase/auth.js';
import { observeSeller } from '../firebase/profiles.js';
import { ROLES, SELLER_STATUSES } from '../firebase/constants.js';
import {
  getWallet,
  getWalletTransactions,
  postTransfer,
  createIdempotencyKey,
  economyErrorMessage
} from '../economy/economy-api.js';
import {
  formatOmni,
  parseOmniInput,
  canonicalOmniInput,
  formatAccountNumber as accountNumber,
  formatDateTime as dateTime,
  onReady,
  createToaster,
  copyText,
  trapDialogKeys,
  downloadCsv
} from '../economy/wallet-core.js';

const PAGE_SIZE = 25;
const state = {
  services: null,
  profile: null,
  balancePreferenceKey: null,
  wallet: null,
  transactions: [],
  nextCursor: null,
  filter: 'all',
  search: '',
  balanceVisible: true,
  activeTransaction: null,
  modalReturnFocus: null,
  transfer: null,
  sending: false,
  loading: false,
  loadingMore: false,
  stopSellerWatch: null,
  activeView: 'overview'
};

const $ = id => document.getElementById(id);
const showToast = createToaster(document.getElementById('walletToast'));

function showGlobalError(message) {
  const box = $('walletGlobalError');
  $('walletGlobalErrorText').textContent = message || '';
  box.hidden = !message;
}

function readBalancePreference(uid) {
  state.balancePreferenceKey = `tasara-wallet-balance:${uid}`;
  try {
    return sessionStorage.getItem(state.balancePreferenceKey) !== 'hidden';
  } catch (_) {
    return true;
  }
}

function saveBalancePreference() {
  if (!state.balancePreferenceKey) return;
  try {
    sessionStorage.setItem(state.balancePreferenceKey, state.balanceVisible ? 'visible' : 'hidden');
  } catch (_) {
    // Balance privacy remains functional in memory when storage is unavailable.
  }
}

function showScreen(name) {
  const allowed = ['overview', 'send', 'receive', 'activity'];
  const view = allowed.includes(name) ? name : 'overview';
  state.activeView = view;
  const overviewHeading = document.querySelector('.wallet-page-heading');
  if (overviewHeading) overviewHeading.hidden = view !== 'overview';
  document.querySelectorAll('.wallet-view').forEach(section => {
    const active = section.id === `walletView${view[0].toUpperCase()}${view.slice(1)}`;
    section.classList.toggle('is-active', active);
    section.setAttribute('aria-hidden', String(!active));
  });
  document.querySelectorAll('[data-wallet-view]').forEach(button => {
    const active = button.dataset.walletView === view;
    if (button.classList.contains('wallet-nav-item') || button.closest('.wallet-mobile-nav')) {
      button.classList.toggle('active', active);
    }
    if (button.classList.contains('wallet-nav-item') || button.closest('.wallet-mobile-nav')) {
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  });
  const titles = {
    overview: ['Your wallet, in one place.', 'View your balance, send Omni and keep track of every transaction.'],
    send: ['Send Omni with confidence.', 'Review the recipient and amount carefully before confirming a transfer.'],
    receive: ['Receive Omni on TASARA.', 'Share your account number with another eligible member.'],
    activity: ['Every transaction, in view.', 'Review the Omni sent and received through your wallet.']
  };
  $('walletPageTitle').textContent = titles[view][0];
  $('walletPageSubtitle').textContent = titles[view][1];
  if (view === 'send') $('walletRecipient')?.focus({ preventScroll: true });
  if (view === 'activity') $('historySearch')?.blur();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function setBalanceText() {
  const wallet = state.wallet;
  if (!wallet) return;
  const value = state.balanceVisible ? formatOmni(wallet.balanceUnits) : '••••••••';
  $('walletBalance').replaceChildren(document.createTextNode(value + ' '));
  const currency = document.createElement('span');
  currency.textContent = 'OMNI';
  $('walletBalance').append(currency);
  $('toggleBalance').setAttribute('aria-pressed', String(!state.balanceVisible));
  $('toggleBalance').setAttribute('aria-label', state.balanceVisible ? 'Hide balance' : 'Show balance');
  $('walletSendAvailableBalance').textContent = `${state.balanceVisible ? formatOmni(wallet.balanceUnits) : '••••••••'} OMNI`;
  renderTransactionAmounts();
}

function renderWallet() {
  const wallet = state.wallet;
  if (!wallet) return;
  const account = accountNumber(wallet.accountNumber);
  const frozen = wallet.status === 'frozen';
  $('walletAccountNumber').textContent = account;
  $('walletDetailAccount').textContent = account;
  $('receiveAccountNumber').textContent = account;
  $('walletDetailStatus').textContent = frozen ? 'Frozen' : 'Active';
  $('walletStatus').textContent = frozen ? 'Wallet frozen' : 'Active wallet';
  $('walletStatus').classList.toggle('is-frozen', frozen);
  $('walletFrozenNotice').hidden = !frozen;
  $('confirmRecipient').textContent = '—';
  setBalanceText();
  $('walletViews').hidden = false;
  $('walletPendingState').hidden = true;
  $('walletLoading').hidden = true;
  syncTransferAvailability();
}

function isCredit(item) { return String(item.direction || '').toUpperCase() === 'CREDIT'; }
const TYPE_LABELS = {
  MEMBER_TRANSFER: 'Member transfer',
  ADMIN_ALLOCATION: 'Administrator allocation',
  REVERSAL: 'Reversal',
  SUPPLY: 'New Omni issued'
};
function transactionTypeLabel(item) { return TYPE_LABELS[item.type] || 'Transfer'; }
function transactionLabel(item) {
  if (item.type === 'REVERSAL') return isCredit(item) ? 'Reversal credit' : 'Reversal debit';
  if (item.type === 'ADMIN_ALLOCATION' && isCredit(item)) return 'Allocation from TASARA';
  /* A member chooses their own display name, so a name alone can impersonate
     (e.g. "TASARA Support"). Whenever a counterparty is a real member account,
     show its account code next to the name — that part cannot be chosen. */
  const code = item.counterpartyAccountNumber ? accountNumber(item.counterpartyAccountNumber) : '';
  const counterparty = item.counterpartyName
    ? (code ? `${item.counterpartyName} (${code})` : item.counterpartyName)
    : (code ? `Account ${code}` : 'TASARA');
  return `${isCredit(item) ? 'Received from' : 'Sent to'} ${counterparty}`;
}

function makeIcon(isIncoming) {
  const wrap = document.createElement('span');
  wrap.className = `wallet-tx-icon ${isIncoming ? 'is-credit' : 'is-debit'}`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', isIncoming ? 'M12 4v15m-6-6 6 6 6-6' : 'M12 20V5m-6 6 6-6 6 6');
  svg.append(path);
  wrap.append(svg);
  return wrap;
}

function makeRecentItem(item) {
  const incoming = isCredit(item);
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'wallet-recent-item';
  const accessibleAmount = state.balanceVisible ? `${formatOmni(item.amountUnits)} Omni` : 'amount hidden';
  row.setAttribute('aria-label', `${transactionLabel(item)}, ${incoming ? 'received' : 'sent'} ${accessibleAmount}. View details.`);
  row.append(makeIcon(incoming));

  const copy = document.createElement('span');
  copy.className = 'wallet-tx-copy';
  const title = document.createElement('span');
  title.className = 'wallet-tx-title';
  title.textContent = transactionLabel(item);
  const date = document.createElement('span');
  date.className = 'wallet-tx-date';
  date.textContent = dateTime(item.createdAt);
  copy.append(title, date);

  const amount = document.createElement('span');
  amount.className = `wallet-tx-amount ${incoming ? 'is-credit' : 'is-debit'}`;
  amount.dataset.amount = String(item.amountUnits);
  amount.textContent = `${incoming ? '+' : '−'}${state.balanceVisible ? formatOmni(item.amountUnits) : '••••'}`;
  row.append(copy, amount);
  row.addEventListener('click', () => openTransaction(item));
  return row;
}

function renderRecent() {
  const host = $('walletRecentList');
  const recent = state.transactions.slice(0, 5);
  if (!recent.length) {
    host.innerHTML = '<div class="wallet-empty-inline">No transactions yet. When Omni is sent or received, the activity will appear here.</div>';
    return;
  }
  host.replaceChildren(...recent.map(makeRecentItem));
}

function filteredTransactions() {
  const query = state.search.toLowerCase();
  return state.transactions.filter(item => {
    const incoming = isCredit(item);
    const filterMatch = state.filter === 'all' || (state.filter === 'received' && incoming) || (state.filter === 'sent' && !incoming);
    const haystack = [item.transactionId, transactionTypeLabel(item), item.counterpartyName, item.counterpartyAccountNumber, item.memo].join(' ').toLowerCase();
    return filterMatch && (!query || haystack.includes(query));
  });
}

function makeHistoryRow(item) {
  const incoming = isCredit(item);
  const row = document.createElement('div');
  row.className = 'wallet-history-row';
  const cp = document.createElement('div');
  cp.className = 'wallet-history-counterparty';
  const identity = document.createElement('div');
  identity.className = 'wallet-tx-copy';
  const title = document.createElement('span');
  title.className = 'wallet-tx-title';
  title.textContent = transactionLabel(item);
  const date = document.createElement('span');
  date.className = 'wallet-tx-date';
  date.textContent = dateTime(item.createdAt);
  identity.append(title, date);
  cp.append(makeIcon(incoming), identity);

  const reference = document.createElement('div');
  reference.className = 'wallet-history-reference';
  reference.textContent = item.transactionId;
  const amount = document.createElement('div');
  amount.className = `wallet-history-amount ${incoming ? 'is-credit' : 'is-debit'}`;
  amount.dataset.amount = String(item.amountUnits);
  amount.textContent = `${incoming ? '+' : '−'}${state.balanceVisible ? formatOmni(item.amountUnits) : '••••'} OMNI`;
  const status = document.createElement('span');
  status.className = 'wallet-history-status';
  status.textContent = 'Recorded';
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
      ? (state.nextCursor ? 'No match in the records loaded so far. Load older transactions to search further.' : 'No transactions match your search or selected filter.')
      : 'No transactions yet. Your sent and received Omni will appear here.';
    host.replaceChildren(empty);
  } else {
    host.replaceChildren(...filtered.map(makeHistoryRow));
  }
  $('historyCount').textContent = `Showing ${filtered.length} matching of ${state.transactions.length} loaded records`;
  $('loadMoreBtn').hidden = !state.nextCursor;
  $('loadMoreBtn').disabled = state.loadingMore;
  $('loadMoreBtn').textContent = state.loadingMore ? 'Loading…' : 'Load older transactions ↓';
}

function renderTransactionAmounts() {
  document.querySelectorAll('.wallet-tx-amount[data-amount], .wallet-history-amount[data-amount], .wallet-modal-amount strong[data-amount], .wallet-modal-balance-after[data-amount]').forEach(element => {
    if (element.dataset.amount === '') return;
    const amount = Number(element.dataset.amount);
    const isCredit = element.classList.contains('is-credit');
    const prefix = isCredit ? '+' : '−';
    const isBalanceAfter = element.classList.contains('wallet-modal-balance-after');
    const suffix = element.classList.contains('wallet-history-amount') || element.closest('.wallet-modal-amount') || isBalanceAfter ? ' OMNI' : '';
    const sign = isBalanceAfter ? '' : prefix;
    element.textContent = `${sign}${state.balanceVisible ? formatOmni(amount) : '••••'}${suffix}`;
  });
}

function rememberModalFocus() {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.modalReturnFocus = active && active.getClientRects().length ? active : $('toggleBalance');
  document.body.classList.add('wallet-modal-open');
}

function closeTransactionModal() {
  const modal = $('transactionModal');
  if (modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('wallet-modal-open');
  const target = state.modalReturnFocus?.isConnected && state.modalReturnFocus.getClientRects().length
    ? state.modalReturnFocus
    : $('toggleBalance');
  target?.focus();
  state.modalReturnFocus = null;
}

function appendModalLine(nodes, name, detail, { amount = null, className = '' } = {}) {
  const line = document.createElement('div');
  line.className = 'wallet-modal-detail-line';
  const key = document.createElement('span');
  key.textContent = name;
  const val = document.createElement('strong');
  val.textContent = String(detail ?? '—');
  if (amount !== null) {
    val.dataset.amount = String(amount);
    if (className) val.classList.add(className);
  }
  line.append(key, val);
  nodes.push(line);
}

function addCopyReference(nodes, reference) {
  if (!reference) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'wallet-copy-reference';
  button.textContent = 'Copy transaction reference';
  button.addEventListener('click', async () => {
    const copied = await copyText(reference);
    showToast(copied ? 'Transaction reference copied.' : `Reference: ${reference}`, !copied);
  });
  nodes.push(button);
}

function openTransaction(item) {
  state.activeTransaction = item;
  const incoming = isCredit(item);
  const host = $('transactionDetailContent');
  $('transactionModalTitle').textContent = incoming ? 'Omni received' : 'Omni sent';
  const amount = document.createElement('div');
  amount.className = 'wallet-modal-amount';
  const label = document.createElement('span');
  label.textContent = incoming ? 'RECEIVED AMOUNT' : 'SENT AMOUNT';
  const value = document.createElement('strong');
  value.dataset.amount = String(item.amountUnits);
  value.classList.add(incoming ? 'is-credit' : 'is-debit');
  value.textContent = `${incoming ? '+' : '−'}${state.balanceVisible ? formatOmni(item.amountUnits) : '••••'} OMNI`;
  amount.append(label, value);

  const nodes = [amount];
  appendModalLine(nodes, 'Transaction reference', item.transactionId);
  appendModalLine(nodes, 'Direction', incoming ? 'Received' : 'Sent');
  appendModalLine(nodes, 'Counterparty', item.counterpartyName || (item.type === 'ADMIN_ALLOCATION' ? 'TASARA' : 'TASARA member'));
  appendModalLine(nodes, 'Account number', item.counterpartyAccountNumber ? accountNumber(item.counterpartyAccountNumber) : '—');
  appendModalLine(nodes, 'Date and time', dateTime(item.createdAt));
  appendModalLine(nodes, 'Transaction type', transactionTypeLabel(item));
  appendModalLine(nodes, 'Note', item.memo || '—');
  const balanceLine = document.createElement('div');
  balanceLine.className = 'wallet-modal-detail-line';
  const balanceLabel = document.createElement('span');
  balanceLabel.textContent = 'Balance after transaction';
  const balanceValue = document.createElement('strong');
  balanceValue.className = 'wallet-modal-balance-after';
  if (item.balanceAfterUnits !== null && item.balanceAfterUnits !== undefined && item.balanceAfterUnits !== '') {
    balanceValue.dataset.amount = String(item.balanceAfterUnits);
  }
  balanceValue.textContent = `${state.balanceVisible ? formatOmni(item.balanceAfterUnits) : '••••'} OMNI`;
  balanceLine.append(balanceLabel, balanceValue);
  nodes.push(balanceLine);
  addCopyReference(nodes, item.transactionId);
  host.replaceChildren(...nodes);
  rememberModalFocus();
  $('transactionModal').hidden = false;
  $('closeTransactionModal').focus();
}

function openTransferReceipt(transfer, receipt) {
  state.activeTransaction = null;
  const reference = receipt?.transactionId || 'Confirmed';
  $('transactionModalTitle').textContent = 'Transfer successful';
  const host = $('transactionDetailContent');
  const success = document.createElement('div');
  success.className = 'wallet-receipt-success';
  success.innerHTML = '<span aria-hidden="true">✓</span><strong>Omni sent successfully</strong><small>Your transfer has been recorded by TASARA.</small>';
  const amount = document.createElement('div');
  amount.className = 'wallet-modal-amount';
  const label = document.createElement('span');
  label.textContent = 'AMOUNT SENT';
  const value = document.createElement('strong');
  value.textContent = `${state.balanceVisible ? formatOmni(transfer.amountUnits) : '••••••••'} OMNI`;
  amount.append(label, value);
  const nodes = [success, amount];
  appendModalLine(nodes, 'Transaction reference', reference);
  appendModalLine(nodes, 'Recipient account', accountNumber(transfer.recipientAccountNumber));
  appendModalLine(nodes, 'Date and time', dateTime(receipt?.createdAt || new Date().toISOString()));
  appendModalLine(nodes, 'Status', receipt?.status === 'POSTED' ? 'Completed' : (receipt?.status || 'Submitted'));
  appendModalLine(nodes, 'Transfer note', transfer.memo || 'No note added');
  addCopyReference(nodes, reference);
  host.replaceChildren(...nodes);
  rememberModalFocus();
  $('transactionModal').hidden = false;
  $('closeTransactionModal').focus();
}

function handleModalKeydown(event) {
  trapDialogKeys(event, $('transactionModal'), closeTransactionModal);
}

async function loadWallet({ append = false } = {}) {
  if (state.loading || state.loadingMore) return;
  state.loading = !append;
  if (append) state.loadingMore = true;
  else {
    $('walletLoading').hidden = !state.wallet;
    $('walletRefreshBtn').disabled = true;
    $('walletRefreshBtn').setAttribute('aria-busy', 'true');
    $('walletRefreshBtn').classList.add('is-refreshing');
  }
  showGlobalError('');
  try {
    if (!append) {
      const payload = await getWallet();
      state.wallet = payload.wallet;
    }
    const history = await getWalletTransactions({
      limit: PAGE_SIZE,
      ...(append && state.nextCursor ? { cursor: state.nextCursor } : {})
    });
    if (append) {
      const known = new Set(state.transactions.map(item => item.transactionId));
      const nextItems = (history.items || []).filter(item => !known.has(item.transactionId));
      state.transactions.push(...nextItems);
    } else {
      state.transactions = history.items || [];
    }
    state.nextCursor = history.nextCursor || null;
    renderWallet();
    renderRecent();
    renderActivity();
  } catch (error) {
    if (error?.code === 'MEMBER_NOT_ELIGIBLE') {
      $('walletLoading').hidden = true;
      $('walletViews').hidden = true;
      $('walletPendingState').hidden = false;
      $('walletPendingMessage').textContent = state.profile?.role === ROLES.SELLER
        ? 'Your wallet becomes available once your Merchant Steward application has been approved by a TASARA Administrator. This page updates automatically when that happens.'
        : economyErrorMessage(error);
      return;
    }
    showGlobalError(economyErrorMessage(error));
    if (!state.wallet) $('walletLoading').hidden = true;
  } finally {
    state.loading = false;
    state.loadingMore = false;
    $('walletRefreshBtn').disabled = false;
    $('walletRefreshBtn').removeAttribute('aria-busy');
    $('walletRefreshBtn').classList.remove('is-refreshing');
    renderActivity();
  }
}

function syncTransferAvailability() {
  const frozen = state.wallet?.status === 'frozen';
  const reviewing = Boolean(state.transfer);
  $('walletSendForm').querySelectorAll('input').forEach(input => {
    input.disabled = frozen || reviewing;
  });
  document.querySelectorAll('button[data-amount]').forEach(button => { button.disabled = frozen || reviewing; });
  const submit = $('walletSendForm').querySelector('button[type="submit"]');
  submit.disabled = frozen || reviewing;
  submit.textContent = frozen ? 'Sending is unavailable' : 'Review transfer →';
  $('walletSendForm').setAttribute('aria-disabled', String(frozen));
}

function resetTransferForm() {
  state.transfer = null;
  $('walletSendForm').reset();
  $('walletTransferConfirm').hidden = true;
  $('walletReviewActions').hidden = false;
  $('walletSendError').hidden = true;
  $('confirmTransferBtn').disabled = false;
  $('confirmTransferBtn').textContent = 'Confirm and send';
  syncTransferAvailability();
}

function validateTransfer() {
  const recipientRaw = $('walletRecipient').value.trim();
  const amountRaw = $('walletSendAmount').value.trim();
  const memo = $('walletSendMemo').value.trim();
  const recipientAccountNumber = recipientRaw.toUpperCase();
  if (!/^[A-Z][A-Z0-9]{7}$/.test(recipientAccountNumber)) {
    throw new Error('Enter the recipient’s 8-character TASARA account code.');
  }
  const amountUnits = parseOmniInput(amountRaw);
  const amountOmni = canonicalOmniInput(amountRaw);
  if (amountUnits === null || !amountOmni) {
    throw new Error('Enter an amount greater than zero using up to three decimal places (minimum 0.001 Omni).');
  }
  if (amountUnits > Number(state.wallet.balanceUnits)) {
    throw new Error('You do not have enough Omni available for this transfer.');
  }
  if (memo.length > 140) throw new Error('The transfer note must be 140 characters or fewer.');
  if (recipientAccountNumber === String(state.wallet.accountNumber || '').toUpperCase()) throw new Error('You cannot send Omni to your own account.');
  return {
    recipientAccountNumber,
    amountOmni,
    amountUnits,
    memo,
    idempotencyKey: createIdempotencyKey()
  };
}

function reviewTransfer() {
  $('walletSendError').hidden = true;
  try {
    state.transfer = validateTransfer();
    $('confirmRecipient').textContent = accountNumber(state.transfer.recipientAccountNumber);
    $('confirmAmount').textContent = `${formatOmni(state.transfer.amountUnits)} OMNI`;
    $('confirmMemo').textContent = state.transfer.memo || 'No note added';
    $('walletSendForm').querySelectorAll('input').forEach(input => { input.disabled = true; });
    document.querySelectorAll('button[data-amount]').forEach(button => { button.disabled = true; });
    $('walletReviewActions').hidden = true;
    $('walletTransferConfirm').hidden = false;
  } catch (error) {
    $('walletSendError').textContent = error.message;
    $('walletSendError').hidden = false;
  }
}

async function confirmTransfer() {
  if (!state.transfer || state.sending) return;
  state.sending = true;
  const button = $('confirmTransferBtn');
  button.disabled = true;
  button.textContent = 'Sending…';
  $('walletSendError').hidden = true;
  try {
    const transfer = { ...state.transfer };
    const response = await postTransfer(transfer);
    const receipt = response?.receipt || response;
    resetTransferForm();
    await loadWallet();
    showScreen('overview');
    openTransferReceipt(transfer, receipt);
  } catch (error) {
    // Keep the original idempotency key when the result may be uncertain.
    button.disabled = false;
    button.textContent = error?.retryable ? 'Retry same transfer' : 'Try again';
    $('walletSendError').textContent = economyErrorMessage(error) + (error?.retryable ? ' Retrying uses the same reference and will not send twice.' : '');
    $('walletSendError').hidden = false;
  } finally {
    state.sending = false;
  }
}

async function copyAccount() {
  const value = accountNumber(state.wallet?.accountNumber);
  if (!value || value === '—') return;
  const copied = await copyText(value);
  showToast(copied ? 'TASARA account number copied.' : `Your account number is ${value}.`, !copied);
}

function exportHistory() {
  if (!state.transactions.length) return showToast('There are no loaded transaction records to export.', true);
  const columns = ['Reference', 'Direction', 'Counterparty', 'Account number', 'Amount (Omni)', 'Balance after (Omni)', 'Date', 'Type', 'Note'];
  const rows = state.transactions.map(item => [
    item.transactionId, isCredit(item) ? 'Received' : 'Sent', item.counterpartyName,
    item.counterpartyAccountNumber, Number(item.amountUnits) / 1000, Number(item.balanceAfterUnits) / 1000, item.createdAt, transactionTypeLabel(item), item.memo
  ]);
  downloadCsv('tasara-omni-transaction-history.csv', columns, rows);
  showToast('Loaded transaction records exported.');
}

/* A Merchant Steward whose application is still pending sees the inactive
   state. When the live application record turns approved, reload the
   server-authoritative wallet so the member never has to refresh the page. */
const DASHBOARD_BY_ROLE = {
  [ROLES.BUYER]: 'dashboard-buyer.html',
  [ROLES.SELLER]: 'dashboard-seller.html',
  [ROLES.ADMIN]: 'dashboard-admin.html'
};

function watchSellerApproval(uid, profile) {
  if (profile.role !== ROLES.SELLER || state.stopSellerWatch) return;
  let lastStatus = null;
  state.stopSellerWatch = observeSeller({ ...state.services, uid }, application => {
    const status = application?.status || null;
    if (status === SELLER_STATUSES.APPROVED && lastStatus !== null && lastStatus !== SELLER_STATUSES.APPROVED) {
      loadWallet().then(() => showScreen(state.activeView || 'overview'));
    }
    lastStatus = status;
  }, () => {});
  window.addEventListener('pagehide', () => state.stopSellerWatch?.(), { once: true });
}

function setupInteractions() {
  document.querySelectorAll('[data-wallet-view]').forEach(button => {
    button.addEventListener('click', () => showScreen(button.dataset.walletView));
  });
  $('toggleBalance').addEventListener('click', () => {
    state.balanceVisible = !state.balanceVisible;
    saveBalancePreference();
    setBalanceText();
    renderRecent();
    renderActivity();
  });
  $('walletRefreshBtn').addEventListener('click', () => loadWallet());
  $('walletRetryBtn').addEventListener('click', () => loadWallet());
  $('copyAccountBtn').addEventListener('click', copyAccount);
  $('copyAccountHeroBtn').addEventListener('click', copyAccount);
  $('receiveCopyBtn').addEventListener('click', copyAccount);
  $('walletSendForm').addEventListener('submit', event => {
    event.preventDefault();
    reviewTransfer();
  });
  $('cancelTransferBtn').addEventListener('click', resetTransferForm);
  $('confirmTransferBtn').addEventListener('click', confirmTransfer);
  document.querySelectorAll('[data-amount]').forEach(button => {
    if (button.tagName === 'BUTTON') button.addEventListener('click', () => { $('walletSendAmount').value = button.dataset.amount; });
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
  $('loadMoreBtn').addEventListener('click', () => { if (state.nextCursor && !state.loadingMore) loadWallet({ append: true }); });
  $('exportHistoryBtn').addEventListener('click', exportHistory);
  $('closeTransactionModal').addEventListener('click', closeTransactionModal);
  $('transactionModal').addEventListener('click', event => { if (event.target === $('transactionModal')) closeTransactionModal(); });
  document.addEventListener('keydown', handleModalKeydown);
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
        if (![ROLES.BUYER, ROLES.SELLER, ROLES.ADMIN].includes(profile.role)) return window.location.replace('login.html');
        if (!hasCurrentLegalAcceptance(profile)) return window.location.replace('accept-terms.html');
        state.profile = profile;
        state.balanceVisible = readBalancePreference(user.uid);
        const dashboard = DASHBOARD_BY_ROLE[profile.role];
        const isAdmin = profile.role === ROLES.ADMIN;
        $('sidebarTreasuryLink').hidden = !isAdmin;
        $('headerTreasuryLink').hidden = !isAdmin;
        if (isAdmin) $('walletRoleLabel').textContent = 'ADMINISTRATOR WALLET';
        $('sidebarDashboardLink').href = dashboard;
        $('headerDashboardLink').href = dashboard;
        $('pendingDashboardLink').href = dashboard;
        $('walletMemberName').textContent = (profile.name || 'Member').split(' ')[0];
        await loadWallet();
        showScreen('overview');
        watchSellerApproval(user.uid, profile);
      } catch (error) {
        showGlobalError(error.message || 'Your wallet could not be loaded. Please sign in again.');
        $('walletLoading').hidden = true;
      }
    });
  } catch (error) {
    showGlobalError(error.message || 'TASARA services are not available.');
    $('walletLoading').hidden = true;
  }
});
