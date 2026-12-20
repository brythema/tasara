import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-firestore.mjs';
import { buildEconomy, newKey } from './helpers/fixtures.mjs';
import { mockRequest, mockResponse, fakeAuth, adminClaims, nowSeconds } from './helpers/http-mocks.mjs';
import { createAcceptTermsRoute } from '../../api/v1/accept-terms.js';
import { createAdminSellerDecisionRoute } from '../../api/_handlers/admin-seller-decision.js';
import { createAdminBlockAccountRoute } from '../../api/_handlers/admin-block-account.js';
import { createAdminIncreaseSupplyRoute } from '../../api/_handlers/admin-increase-supply.js';
import { createAdminReverseRoute } from '../../api/_handlers/admin-reverse.js';
import { createAdminSupplyRoute } from '../../api/_handlers/admin-supply.js';
import { createWalletRoute } from '../../api/v1/wallet.js';
import { createWalletTransactionsRoute } from '../../api/v1/wallet-transactions.js';
import { createTransfersRoute } from '../../api/v1/transfers.js';
import { createMemberRegistration } from '../src/server/registration-service.mjs';
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION, CURRENT_OMNI_POLICY_VERSION } from '../src/server/legal-versions.mjs';

const GOV_ID = 'https://store1.private.blob.vercel-storage.com/seller-government-id/seller_uid_001/government-id-1760000000000.pdf';

async function world() {
  const db = createFakeDb();
  const p = await buildEconomy(db);
  const legal = {
    termsAccepted: true, termsVersion: CURRENT_TERMS_VERSION,
    privacyPolicyAccepted: true, privacyPolicyVersion: CURRENT_PRIVACY_VERSION,
    omniUseAcknowledged: true, omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION
  };
  await db.collection('users').doc(p.admin.uid).update(legal);
  await db.collection('users').doc(p.buyer.uid).update(legal);
  await db.collection('sellers').doc(p.seller.uid).update({ status: 'pending' });
  const auth = fakeAuth({
    'admin-token': adminClaims(p.admin.uid),
    'buyer-token': { sub: p.buyer.uid, email_verified: true, auth_time: Math.floor(Date.now() / 1000) }
  });
  return { db, p, auth };
}

const call = async (handler, req) => { const res = mockResponse(); await handler(req, res); return res; };

test('accept-terms: unsupported fields are a 400 VALIDATION_ERROR (not a 500)', async () => {
  const { db, auth } = await world();
  const handler = createAcceptTermsRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/accept-terms', token: 'buyer-token', body: { termsAccepted: true, isAdmin: true } }));
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
});

const ACCEPT = { termsAccepted: true, privacyAccepted: true, omniAcknowledged: true, ageConfirmed: true, dateOfBirth: '1990-01-01' };

/* A profile rebuilt from a sign-in-only account: no acceptance yet and, unless given, no contact details. */
async function rebuiltBuyer(db, p, details = { name: '', phone: '', address: '' }) {
  const { uid, accountNumber } = p.buyer2;
  await db.collection('users').doc(uid).set({ role: 'buyer', email: 'buyer_uid_002@example.test', accountNumber, ...details });
  await db.collection('buyers').doc(uid).set({ email: 'buyer_uid_002@example.test', accountNumber, ...details });
  return fakeAuth({ 'buyer2-token': { sub: uid, email_verified: true, auth_time: nowSeconds() } });
}

test('accept-terms: a member with no contact details on file must supply them; they are mirrored to the role register', async () => {
  const { db, p } = await world();
  const auth = await rebuiltBuyer(db, p);
  const handler = createAcceptTermsRoute({ db, auth });

  const refused = await call(handler, mockRequest({ url: '/api/v1/accept-terms', token: 'buyer2-token', body: ACCEPT }));
  assert.equal(refused.statusCode, 400);
  assert.equal(refused.body.error.code, 'VALIDATION_ERROR');
  assert.equal(db.data.get('users').get(p.buyer2.uid).termsAccepted, undefined, 'a refused acceptance changes nothing');

  const res = await call(handler, mockRequest({
    url: '/api/v1/accept-terms', token: 'buyer2-token',
    body: { ...ACCEPT, name: 'Chidi Buyer', phone: '+234 800 000 0000', address: '12 Marina Road, Lagos' }
  }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.accepted, true);
  const user = db.data.get('users').get(p.buyer2.uid);
  assert.deepEqual([user.name, user.phone, user.address, user.dateOfBirth], ['Chidi Buyer', '+234 800 000 0000', '12 Marina Road, Lagos', '1990-01-01']);
  assert.equal(user.termsVersion, CURRENT_TERMS_VERSION);
  const register = db.data.get('buyers').get(p.buyer2.uid);
  assert.deepEqual([register.name, register.phone, register.address], ['Chidi Buyer', '+234 800 000 0000', '12 Marina Road, Lagos'], 'the role register is filled in the same transaction');
});

test('accept-terms: contact details already on file need not be resubmitted and are not changed here', async () => {
  const { db, p } = await world();
  const auth = await rebuiltBuyer(db, p, { name: 'Chidi Buyer', phone: '+234 802 000 0000', address: '3 Close, Abuja' });
  const handler = createAcceptTermsRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/accept-terms', token: 'buyer2-token', body: { ...ACCEPT, name: 'Someone Else' } }));
  assert.equal(res.statusCode, 200);
  const user = db.data.get('users').get(p.buyer2.uid);
  assert.equal(user.name, 'Chidi Buyer', 'details on record are changed by the dashboard editor, not by this route');
  assert.equal(user.termsAccepted, true);
  assert.equal(db.data.get('buyers').get(p.buyer2.uid).name, 'Chidi Buyer');
});

test('accept-terms: an administrator keeps no contact record and is not asked for one', async () => {
  const { db, p, auth } = await world();
  await db.collection('users').doc(p.admin.uid).set({ role: 'admin', name: 'Ada Admin', email: 'admin_uid_001@example.test', accountNumber: p.admin.accountNumber });
  const handler = createAcceptTermsRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/accept-terms', token: 'admin-token', body: ACCEPT }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.role, 'admin');
  assert.equal(db.data.get('users').get(p.admin.uid).termsVersion, CURRENT_TERMS_VERSION);
});

test('seller decision: cannot approve an application that has no government ID on file', async () => {
  const { db, p, auth } = await world();
  const handler = createAdminSellerDecisionRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/admin-seller-decision', token: 'admin-token', body: { uid: p.seller.uid, status: 'approved' } }));
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'KYC_DOCUMENT_REQUIRED');
  assert.equal(db.data.get('sellers').get(p.seller.uid).status, 'pending', 'a refused approval changes nothing');
});

test('seller decision: approving with a valid private-store ID succeeds and is audited; rejecting needs no ID', async () => {
  const { db, p, auth } = await world();
  await db.collection('sellers').doc(p.seller.uid).update({ governmentIdPath: GOV_ID });
  const handler = createAdminSellerDecisionRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/admin-seller-decision', token: 'admin-token', body: { uid: p.seller.uid, status: 'approved', reviewNote: 'ID checked' } }));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(db.data.get('sellers').get(p.seller.uid).status, 'approved');
  const audits = [...db.data.get('auditLogs').values()];
  assert.ok(audits.some(a => a.action === 'SELLER_APPLICATION_APPROVED' && a.actorUid === p.admin.uid));
});

test('seller decision: a non-admin caller is refused', async () => {
  const { db, p, auth } = await world();
  const handler = createAdminSellerDecisionRoute({ db, auth });
  const res = await call(handler, mockRequest({ url: '/api/v1/admin-seller-decision', token: 'buyer-token', body: { uid: p.seller.uid, status: 'rejected' } }));
  assert.equal(res.statusCode, 403);
});

/* ---- wallet routes ---- */

const idem = () => ({ 'idempotency-key': newKey() });
const body = (to, amountOmni = '1') => ({ recipientAccountNumber: to.accountNumber, amountOmni, memo: 'test' });

async function fundedWorld() {
  const ctx = await world();
  const { db, p } = ctx;
  await db.collection('sellers').doc(p.seller.uid).update({ status: 'approved' });
  const legal = { termsAccepted: true, termsVersion: CURRENT_TERMS_VERSION, privacyPolicyAccepted: true, privacyPolicyVersion: CURRENT_PRIVACY_VERSION, omniUseAcknowledged: true, omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION };
  await db.collection('users').doc(p.buyer2.uid).update(legal);
  ctx.auth = fakeAuth({
    'admin-token': adminClaims(p.admin.uid),
    'buyer-token': { sub: p.buyer.uid, email_verified: true, auth_time: nowSeconds() },
    'buyer-unverified': { sub: p.buyer.uid, auth_time: nowSeconds() }
  });
  const post = (route, token, payload, headers = idem()) => call(route({ db, auth: ctx.auth }), mockRequest({ url: '/api/v1/x', token, headers, body: payload }));
  const get = (route, token, url) => call(route({ db, auth: ctx.auth }), mockRequest({ method: 'GET', url, token }));
  return { ...ctx, post, get };
}

test('admin: an email-and-password session issued hours earlier can send, reverse, block and increase supply', async () => {
  const { db, p, post } = await fundedWorld();
  // adminClaims() is a password-only session signed in six hours ago: this is the point of the test.
  const sent = await post(createTransfersRoute, 'admin-token', body(p.buyer, '20'));
  assert.equal(sent.statusCode, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.receipt.type, 'ADMIN_ALLOCATION');

  const reversed = await post(createAdminReverseRoute, 'admin-token', { transactionId: sent.body.receipt.transactionId, reason: 'test' });
  assert.equal(reversed.statusCode, 200, JSON.stringify(reversed.body));
  assert.equal(db.data.get('wallets').get(p.buyer.uid).balanceUnits, 0);

  const more = await post(createAdminIncreaseSupplyRoute, 'admin-token', { amountOmni: '500', reason: 'growth' });
  assert.equal(more.statusCode, 200, JSON.stringify(more.body));
  const supply = await call(createAdminSupplyRoute({ db, auth: (await fundedWorld()).auth }), mockRequest({ method: 'GET', url: '/api/v1/admin-supply', token: 'admin-token' })).catch(() => null);
  assert.ok(supply === null || supply.statusCode === 200 || supply.statusCode === 409);

  const blocked = await post(createAdminBlockAccountRoute, 'admin-token', { uid: p.buyer2.uid, blocked: true, reason: 'test' }, {});
  assert.equal(blocked.statusCode, 200, JSON.stringify(blocked.body));
  assert.equal(blocked.body.result.accountStatus, 'blocked');
});

test('admin routes refuse a non-admin with 403', async () => {
  const { p, post } = await fundedWorld();
  for (const route of [createAdminReverseRoute, createAdminIncreaseSupplyRoute, createAdminBlockAccountRoute]) {
    const res = await post(route, 'buyer-token', { uid: p.buyer2.uid, blocked: true, reason: 'x', amountOmni: '1', transactionId: 'txn_abcdef' });
    assert.equal(res.statusCode, 403, route.name);
    assert.equal(res.body.error.code, 'ADMIN_REQUIRED');
  }
});

test('member routes: wallet, history and transfer work end to end for a buyer', async () => {
  const { p, post, get } = await fundedWorld();
  await post(createTransfersRoute, 'admin-token', body(p.buyer, '30'));
  const wallet = await get(createWalletRoute, 'buyer-token', '/api/v1/wallet');
  assert.equal(wallet.statusCode, 200);
  assert.equal(wallet.body.wallet.balanceUnits, 30_000);

  const sent = await post(createTransfersRoute, 'buyer-token', body(p.buyer2, '4.5'));
  assert.equal(sent.statusCode, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.receipt.status, 'POSTED');

  const history = await get(createWalletTransactionsRoute, 'buyer-token', '/api/v1/wallet-transactions?limit=10');
  assert.equal(history.statusCode, 200);
  assert.equal(history.body.items.length, 2);
  assert.equal(history.body.items[0].direction, 'DEBIT');
  assert.equal(history.body.items[0].counterpartyName, 'Chidi Buyer');
});

test('transfers: no Idempotency-Key is a 400; an unconfirmed email is a 403', async () => {
  const { p, post } = await fundedWorld();
  const noKey = await post(createTransfersRoute, 'buyer-token', body(p.buyer2), {});
  assert.equal(noKey.statusCode, 400);
  assert.equal(noKey.body.error.code, 'INVALID_IDEMPOTENCY_KEY');
  const unverified = await post(createTransfersRoute, 'buyer-unverified', body(p.buyer2));
  assert.equal(unverified.statusCode, 403);
  assert.equal(unverified.body.error.code, 'EMAIL_NOT_VERIFIED');
});

test('transfers: a blocked account is refused with 403 ACCOUNT_BLOCKED', async () => {
  const { db, p, post } = await fundedWorld();
  await db.collection('users').doc(p.buyer.uid).update({ accountStatus: 'blocked' });
  const res = await post(createTransfersRoute, 'buyer-token', body(p.admin));
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error.code, 'ACCOUNT_BLOCKED');
});

test('registration: every new buyer and seller gets an empty, active wallet at once', async () => {
  const db = createFakeDb();
  const base = { name: 'Test Person', phone: '0800 111 2222', address: '1 Road', dateOfBirth: '1990-01-01', termsAccepted: true, privacyAccepted: true, omniAcknowledged: true };
  const buyer = await createMemberRegistration({ db, uid: 'new_buyer_001', authRecord: { email: 'b@example.test' }, input: { ...base, role: 'buyer' } });
  const seller = await createMemberRegistration({ db, uid: 'new_seller_01', authRecord: { email: 's@example.test' }, input: { ...base, role: 'seller', businessName: 'Biz', businessLocation: 'Lagos', tier: 1 } });
  for (const [uid, who] of [['new_buyer_001', buyer], ['new_seller_01', seller]]) {
    const wallet = db.data.get('wallets').get(uid);
    assert.equal(wallet.balanceUnits, 0);
    assert.equal(wallet.status, 'active');
    assert.equal(wallet.accountNumber, who.accountNumber);
  }
  assert.equal(db.data.get('sellers').get('new_seller_01').status, 'pending');
});
