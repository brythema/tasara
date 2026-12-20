import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-firestore.mjs';
import { buildEconomy, newKey } from './helpers/fixtures.mjs';
import { fakeAuth } from './helpers/http-mocks.mjs';
import { sendOmni } from '../src/server/economy/transfer-service.mjs';
import { reverseTransaction } from '../src/server/economy/reversal-service.mjs';
import { initialiseEconomy, increaseSupply } from '../src/server/economy/supply-service.mjs';
import { setAccountBlocked } from '../src/server/economy/account-status-service.mjs';
import { reconcileEconomy } from '../src/server/economy/reconciliation-service.mjs';
import {
  getMemberWalletView, getMemberHistory, getAdminSupplySummary, listAdminTransactions,
  adminLookupWallet, setWalletStatus
} from '../src/server/economy/wallet-service.mjs';

const OMNI = 1000; // subunits per Omni

async function world() {
  const db = createFakeDb();
  const p = await buildEconomy(db);
  const send = (from, to, omni, extra = {}) => sendOmni({
    db, actorUid: from.uid, recipientAccountNumber: to.accountNumber, amountOmni: String(omni),
    memo: extra.memo ?? 'test', idempotencyKey: extra.key ?? newKey(), adminOnly: extra.adminOnly
  });
  const balance = id => db.data.get('wallets').get(id).balanceUnits;
  const treasury = () => balance('_treasury');
  return { db, p, send, balance, treasury };
}

const code = async promise => { try { await promise; return null; } catch (e) { return e.code; } };

test('set-up: the treasury starts with 10,000 Omni, one permanent SUPPLY record, and cannot be set up twice', async () => {
  const { db, treasury } = await world();
  assert.equal(treasury(), 10_000 * OMNI);
  const supply = [...db.data.get('transactions').values()];
  assert.equal(supply.length, 1);
  assert.equal(supply[0].type, 'SUPPLY');
  assert.equal(await code(initialiseEconomy({ db })), 'GENESIS_EXISTS');
  assert.equal((await reconcileEconomy({ db })).ok, true);
});

test('reconciliation paginates every wallet and transaction and still verifies a complete ledger', async () => {
  const { db } = await world();
  const report = await reconcileEconomy({ db, pageSize: 1, maxTransactions: 100, maxWallets: 100 });
  assert.equal(report.complete, true);
  assert.equal(report.ok, true);
  assert.equal(report.walletCount, 4);
  assert.equal(report.transactionCount, 1);
  assert.equal(report.walletTotalUnits, 10_000 * OMNI);
});

test('reconciliation caps reads without presenting an incomplete scan as a pass', async () => {
  const { db } = await world();
  const report = await reconcileEconomy({ db, pageSize: 1, maxTransactions: 100, maxWallets: 1 });
  assert.equal(report.complete, false);
  assert.equal(report.ok, false);
  assert.equal(report.walletCount, 1);
  assert.equal(report.walletTotalUnits, null);
  assert.match(report.issues.join(' '), /Partial scan: wallets were capped at 1/);
  assert.match(report.issues.join(' '), /Total-supply comparison was skipped/);
});

test('registration shape: a buyer wallet exists and is empty and active before anyone sends it anything', async () => {
  const { db, p } = await world();
  const w = db.data.get('wallets').get(p.buyer.uid);
  assert.equal(w.balanceUnits, 0);
  assert.equal(w.status, 'active');
  const view = await getMemberWalletView({ db, actorUid: p.buyer.uid });
  assert.equal(view.balanceUnits, 0);
  assert.equal(view.unitLabel, 'Omni');
});

test('everyone can send to everyone: admin, seller and buyer in every direction', async () => {
  const { p, send, balance, treasury } = await world();
  await send(p.admin, p.buyer, 100);                 // admin -> buyer (allocation)
  await send(p.admin, p.seller, 100);                // admin -> seller
  await send(p.buyer, p.buyer2, 10);                 // buyer -> buyer
  await send(p.buyer, p.seller, 20);                 // buyer -> seller
  await send(p.seller, p.buyer, 5);                  // seller -> buyer
  await send(p.seller, p.admin, 15);                 // seller -> admin (lands in the treasury)
  await send(p.buyer2, p.admin, 4);                  // buyer -> admin
  assert.equal(balance(p.buyer.uid), (100 - 10 - 20 + 5) * OMNI);
  assert.equal(balance(p.buyer2.uid), 6 * OMNI);
  assert.equal(balance(p.seller.uid), (100 + 20 - 5 - 15) * OMNI);
  assert.equal(treasury(), (10_000 - 200 + 15 + 4) * OMNI);
});

test('an admin sending is an ADMIN_ALLOCATION; anyone else sending is a MEMBER_TRANSFER', async () => {
  const { db, p, send } = await world();
  const a = await send(p.admin, p.buyer, 50);
  const b = await send(p.buyer, p.seller, 5);
  const txs = db.data.get('transactions');
  assert.equal(txs.get(a.transactionId).type, 'ADMIN_ALLOCATION');
  assert.equal(txs.get(b.transactionId).type, 'MEMBER_TRANSFER');
  assert.deepEqual(txs.get(b.transactionId).participants, [p.buyer.uid, p.seller.uid]);
});

test('the same Idempotency-Key never sends twice; a different request on that key is refused', async () => {
  const { p, send, balance } = await world();
  await send(p.admin, p.buyer, 50);
  const key = newKey();
  const first = await send(p.buyer, p.buyer2, 10, { key });
  const again = await send(p.buyer, p.buyer2, 10, { key });
  assert.equal(again.replayed, true);
  assert.equal(again.transactionId, first.transactionId);
  assert.equal(balance(p.buyer.uid), 40 * OMNI);
  assert.equal(await code(send(p.buyer, p.buyer2, 11, { key })), 'IDEMPOTENCY_CONFLICT');
});

test('refusals: not enough Omni, own account, unknown code, bad amount, admin-only memo', async () => {
  const { p, send } = await world();
  assert.equal(await code(send(p.buyer, p.seller, 1)), 'INSUFFICIENT_FUNDS');
  await send(p.admin, p.buyer, 5);
  assert.equal(await code(send(p.buyer, p.buyer, 1)), 'SELF_TRANSFER');
  assert.equal(await code(send(p.admin, p.admin, 1)), 'SELF_TRANSFER');
  assert.equal(await code(send(p.buyer, { accountNumber: 'ZZZZZZZZ' }, 1)), 'MEMBER_NOT_FOUND');
  assert.equal(await code(send(p.buyer, p.seller, '0')), 'INVALID_AMOUNT');
  assert.equal(await code(send(p.buyer, p.seller, '1.2345')), 'INVALID_AMOUNT');
  assert.equal(await code(send(p.buyer, p.seller, 1, { adminOnly: true })), 'ADMIN_REQUIRED');
  assert.equal(await code(send(p.admin, p.buyer, 1, { memo: '', adminOnly: true })), 'INVALID_MEMO');
  assert.equal(await code(send(p.admin, p.buyer, 10_001)), 'TREASURY_SHORTAGE');
});

test('a seller whose application is not approved can neither send nor receive; approval switches it on', async () => {
  const { db, p, send } = await world();
  await send(p.admin, p.buyer, 10);
  await db.collection('sellers').doc(p.seller.uid).update({ status: 'pending' });
  assert.equal(await code(send(p.buyer, p.seller, 1)), 'MEMBER_NOT_ELIGIBLE');
  assert.equal(await code(send(p.seller, p.buyer, 1)), 'MEMBER_NOT_ELIGIBLE');
  assert.equal(await code(getMemberWalletView({ db, actorUid: p.seller.uid })), 'MEMBER_NOT_ELIGIBLE');
  await db.collection('sellers').doc(p.seller.uid).update({ status: 'approved' });
  await send(p.buyer, p.seller, 1);
  assert.equal((await getMemberWalletView({ db, actorUid: p.seller.uid })).balanceUnits, OMNI);
});

test('freeze: a frozen wallet cannot send or receive; unfreezing restores it; both are audited', async () => {
  const { db, p, send, balance } = await world();
  await send(p.admin, p.buyer, 10);
  await send(p.admin, p.buyer2, 10);
  const f = await setWalletStatus({ db, actorUid: p.admin.uid, accountNumber: p.buyer.accountNumber, status: 'frozen', reason: 'checking' });
  assert.equal(f.status, 'frozen');
  assert.equal(await code(send(p.buyer, p.buyer2, 1)), 'FROZEN_WALLET');
  assert.equal(await code(send(p.buyer2, p.buyer, 1)), 'FROZEN_WALLET');
  assert.equal(balance(p.buyer.uid), 10 * OMNI, 'a freeze never changes a balance');
  assert.equal((await setWalletStatus({ db, actorUid: p.admin.uid, accountNumber: p.buyer.accountNumber, status: 'frozen', reason: 'again' })).unchanged, true);
  await setWalletStatus({ db, actorUid: p.admin.uid, accountNumber: p.buyer.accountNumber, status: 'active', reason: 'cleared' });
  await send(p.buyer, p.buyer2, 1);
  const actions = [...db.data.get('auditLogs').values()].map(a => a.action);
  assert.ok(actions.includes('WALLET_FROZEN') && actions.includes('WALLET_UNFROZEN'));
  assert.equal(await code(setWalletStatus({ db, actorUid: p.admin.uid, accountNumber: p.admin.accountNumber, status: 'frozen', reason: 'x' })), 'INVALID_WALLET_STATUS');
});

test('block: freezes the wallet, switches off sign-in, refuses every action; unblock restores everything', async () => {
  const { db, p, send, balance } = await world();
  await send(p.admin, p.buyer, 10);
  const auth = fakeAuth({});
  const blocked = await setAccountBlocked({ db, auth, actorUid: p.admin.uid, targetUid: p.buyer.uid, blocked: true, reason: 'fraud report' });
  assert.equal(blocked.accountStatus, 'blocked');
  assert.equal(blocked.signInDisabled, true);
  assert.deepEqual(auth.calls[0], ['updateUser', p.buyer.uid, { disabled: true }]);
  assert.equal(auth.calls[1][0], 'revokeRefreshTokens');
  assert.equal(db.data.get('users').get(p.buyer.uid).accountStatus, 'blocked');
  assert.equal(db.data.get('buyers').get(p.buyer.uid).accountStatus, 'blocked');
  assert.equal(await code(send(p.buyer, p.buyer2, 1)), 'ACCOUNT_BLOCKED');
  assert.equal(await code(send(p.buyer2, p.buyer, 1)), 'ACCOUNT_BLOCKED');
  assert.equal(balance(p.buyer.uid), 10 * OMNI, 'nothing is taken from a blocked account');

  const un = await setAccountBlocked({ db, auth, actorUid: p.admin.uid, targetUid: p.buyer.uid, blocked: false, reason: 'cleared' });
  assert.equal(un.accountStatus, 'active');
  assert.deepEqual(auth.calls[2], ['updateUser', p.buyer.uid, { disabled: false }]);
  await send(p.buyer, p.buyer2, 1);

  assert.equal(await code(setAccountBlocked({ db, auth, actorUid: p.admin.uid, targetUid: p.admin.uid, blocked: true, reason: 'x' })), 'MISSING_FIELD');
  assert.equal(await code(setAccountBlocked({ db, auth, actorUid: p.admin.uid, targetUid: 'someone_else_admin', blocked: true, reason: 'x' })), 'MEMBER_NOT_FOUND');
});

test('reversal: moves the Omni back as a linked record, marks the original, and works only once', async () => {
  const { db, p, send, balance, treasury } = await world();
  const original = await send(p.admin, p.buyer, 100);
  const rev = await reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: original.transactionId, reason: 'sent in error', idempotencyKey: newKey() });
  assert.equal(rev.type, 'REVERSAL');
  assert.equal(rev.reversalOfTransactionId, original.transactionId);
  assert.equal(balance(p.buyer.uid), 0);
  assert.equal(treasury(), 10_000 * OMNI);
  assert.equal(db.data.get('transactions').get(original.transactionId).reversedBy, rev.transactionId);
  assert.equal(await code(reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: original.transactionId, reason: 'again', idempotencyKey: newKey() })), 'DUPLICATE_REVERSAL');
  assert.equal(await code(reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: rev.transactionId, reason: 'undo', idempotencyKey: newKey() })), 'NON_REVERSIBLE_TRANSACTION');
  assert.equal((await reconcileEconomy({ db })).ok, true);
});

test('reversal: refused when the receiver already spent the Omni; allowed while frozen or blocked', async () => {
  const { db, p, send, balance } = await world();
  const toBuyer = await send(p.admin, p.buyer, 10);
  await send(p.buyer, p.seller, 8);
  const reason = 'wrong person';
  assert.equal(await code(reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: toBuyer.transactionId, reason, idempotencyKey: newKey() })), 'INSUFFICIENT_FUNDS');

  const second = await send(p.admin, p.buyer2, 5);
  await setWalletStatus({ db, actorUid: p.admin.uid, accountNumber: p.buyer2.accountNumber, status: 'frozen', reason: 'hold' });
  await setAccountBlocked({ db, auth: fakeAuth({}), actorUid: p.admin.uid, targetUid: p.buyer2.uid, blocked: true, reason: 'hold' });
  await reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: second.transactionId, reason, idempotencyKey: newKey() });
  assert.equal(balance(p.buyer2.uid), 0);
  assert.equal(await code(reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: 'txn_does-not-exist', reason, idempotencyKey: newKey() })), 'TRANSACTION_NOT_FOUND');
});

test('reversal: the same key replays instead of reversing twice', async () => {
  const { db, p, send, balance } = await world();
  const original = await send(p.admin, p.buyer, 10);
  const key = newKey();
  const first = await reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: original.transactionId, reason: 'oops', idempotencyKey: key });
  const again = await reverseTransaction({ db, actorUid: p.admin.uid, originalTransactionId: original.transactionId, reason: 'oops', idempotencyKey: key });
  assert.equal(again.replayed, true);
  assert.equal(again.transactionId, first.transactionId);
  assert.equal(balance(p.buyer.uid), 0);
});

test('increase supply: total and treasury grow together, it is a permanent record, and a retry does not add twice', async () => {
  const { db, p, treasury } = await world();
  const key = newKey();
  const a = await increaseSupply({ db, actorUid: p.admin.uid, amountOmni: '5000', reason: 'more members', idempotencyKey: key });
  assert.equal(a.totalSupplyUnits, 15_000 * OMNI);
  assert.equal(treasury(), 15_000 * OMNI);
  assert.equal((await increaseSupply({ db, actorUid: p.admin.uid, amountOmni: '5000', reason: 'more members', idempotencyKey: key })).replayed, true);
  assert.equal(treasury(), 15_000 * OMNI);
  assert.equal(await code(increaseSupply({ db, actorUid: p.admin.uid, amountOmni: '1', reason: '', idempotencyKey: newKey() })), 'INVALID_MEMO');
  const summary = await getAdminSupplySummary({ db });
  assert.equal(summary.totalSupplyUnits, 15_000 * OMNI);
  assert.equal(summary.circulatingUnits, 0);
  assert.equal((await reconcileEconomy({ db })).ok, true);
});

test('history: both sides see the record with the right direction, counterparty and balance; pages chain', async () => {
  const { db, p, send } = await world();
  await send(p.admin, p.buyer, 50, { memo: 'welcome' });
  for (let i = 0; i < 4; i += 1) await send(p.buyer, p.seller, 1);

  const page1 = await getMemberHistory({ db, actorUid: p.buyer.uid, limit: 3 });
  assert.equal(page1.items.length, 3);
  assert.ok(page1.nextCursor);
  const page2 = await getMemberHistory({ db, actorUid: p.buyer.uid, limit: 3, cursor: page1.nextCursor });
  assert.equal(page2.items.length, 2);
  assert.equal(page2.nextCursor, null);
  const all = [...page1.items, ...page2.items];
  assert.equal(new Set(all.map(i => i.transactionId)).size, 5);

  const welcome = all.find(i => i.memo === 'welcome');
  assert.equal(welcome.direction, 'CREDIT');
  assert.equal(welcome.counterpartyName, 'TASARA');
  assert.equal(welcome.balanceAfterUnits, 50 * OMNI);
  const sent = all.find(i => i.direction === 'DEBIT');
  assert.equal(sent.counterpartyName, 'Sade Seller');
  assert.equal(sent.counterpartyAccountNumber, p.seller.accountNumber);

  const sellerView = await getMemberHistory({ db, actorUid: p.seller.uid });
  assert.equal(sellerView.items.length, 4);
  assert.ok(sellerView.items.every(i => i.direction === 'CREDIT'));
  assert.equal(await code(getMemberHistory({ db, actorUid: p.seller.uid, cursor: welcome.transactionId })), 'VALIDATION_ERROR');
});

test('admin views: the admin wallet is the treasury, the list shows every record, lookup shows a member', async () => {
  const { db, p, send } = await world();
  await send(p.admin, p.buyer, 30);
  await send(p.buyer, p.admin, 5);
  const adminView = await getMemberWalletView({ db, actorUid: p.admin.uid });
  assert.equal(adminView.balanceUnits, (10_000 - 30 + 5) * OMNI);

  const list = await listAdminTransactions({ db, limit: 10 });
  assert.equal(list.items.length, 3);
  assert.equal(list.items[0].fromName, 'Bola Buyer');
  assert.equal(list.nextCursor, null);

  const lookup = await adminLookupWallet({ db, accountNumber: p.buyer.accountNumber });
  assert.equal(lookup.member.name, 'Bola Buyer');
  assert.equal(lookup.member.eligible, true);
  assert.equal(lookup.wallet.balanceUnits, 25 * OMNI);
  assert.equal(lookup.recent.length, 2);
  assert.equal(await code(adminLookupWallet({ db, accountNumber: 'ZZZZZZZZ' })), 'MEMBER_NOT_FOUND');
});

test('balance check: passes on an honest economy and names the wallet when a balance is tampered with', async () => {
  const { db, p, send } = await world();
  await send(p.admin, p.buyer, 30);
  await send(p.buyer, p.seller, 12);
  assert.equal((await reconcileEconomy({ db })).ok, true);
  db.data.get('wallets').get(p.seller.uid).balanceUnits += 7 * OMNI;
  const report = await reconcileEconomy({ db });
  assert.equal(report.ok, false);
  assert.ok(report.issues.some(i => i.includes(p.seller.uid)));
});
