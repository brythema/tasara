import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDb } from './helpers/fake-firestore.mjs';
import { buildEconomy, newKey } from './helpers/fixtures.mjs';
import { mockRequest, mockResponse, fakeAuth, nowSeconds } from './helpers/http-mocks.mjs';
import { updateSellerDetails } from '../src/server/seller-details-service.mjs';
import { sendOmni } from '../src/server/economy/transfer-service.mjs';
import { createSellerDetailsRoute } from '../../api/v1/seller-details.js';
import { createTransfersRoute } from '../../api/v1/transfers.js';
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION, CURRENT_OMNI_POLICY_VERSION } from '../src/server/legal-versions.mjs';

const postAdminAllocation = args => sendOmni({ ...args, adminOnly: true });
const postMemberTransfer = args => sendOmni(args);

const legal = {
  termsAccepted: true, termsVersion: CURRENT_TERMS_VERSION,
  privacyPolicyAccepted: true, privacyPolicyVersion: CURRENT_PRIVACY_VERSION,
  omniUseAcknowledged: true, omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION
};

async function world() {
  const db = createFakeDb();
  const p = await buildEconomy(db);
  for (const person of [p.buyer, p.seller]) await db.collection('users').doc(person.uid).update(legal);
  await db.collection('users').doc(p.seller.uid).update({ phone: '0800 000 0000', address: '1 Old Road' });
  await db.collection('sellers').doc(p.seller.uid).update({ phone: '0800 000 0000', address: '1 Old Road' });
  const auth = fakeAuth({
    seller: { sub: p.seller.uid, email_verified: true, auth_time: nowSeconds() },
    unverified: { sub: p.seller.uid, auth_time: nowSeconds() },
    buyer: { sub: p.buyer.uid, email_verified: true, auth_time: nowSeconds() }
  });
  return { db, p, auth };
}

const status = (db, uid) => db.data.get('sellers').get(uid).status;
const rejects = async (promise, code) => assert.rejects(promise, error => { assert.equal(error.code, code); return true; });
const post = async (handler, req) => { const res = mockResponse(); await handler(req, res); return res; };

test('an approved seller who edits any detail goes back to pending, and the change is audited', async () => {
  const { db, p } = await world();
  assert.equal(status(db, p.seller.uid), 'approved');

  const result = await updateSellerDetails({ db, uid: p.seller.uid, input: { phone: '0800 111 2222' } });
  assert.deepEqual(result, { status: 'pending', previousStatus: 'approved', changed: ['phone'] });
  assert.equal(status(db, p.seller.uid), 'pending');
  assert.equal(db.data.get('users').get(p.seller.uid).phone, '0800 111 2222', 'the profile and the seller record stay in step');
  assert.equal(db.data.get('sellers').get(p.seller.uid).phone, '0800 111 2222');

  const audit = [...db.data.get('auditLogs').values()].find(entry => entry.action === 'SELLER_DETAILS_EDITED');
  assert.ok(audit);
  assert.equal(audit.actorUid, p.seller.uid);
  assert.match(audit.detail, /phone/);
});

test('business-field edits also return the seller to pending and update only the seller record', async () => {
  const { db, p } = await world();
  await updateSellerDetails({ db, uid: p.seller.uid, input: { businessName: 'New Trading Co' } });
  assert.equal(status(db, p.seller.uid), 'pending');
  assert.equal(db.data.get('sellers').get(p.seller.uid).businessName, 'New Trading Co');
  assert.equal(db.data.get('users').get(p.seller.uid).businessName, undefined);
});

test('submitting values that match what is already on file changes nothing', async () => {
  const { db, p } = await world();
  await rejects(updateSellerDetails({ db, uid: p.seller.uid, input: { phone: '0800 000 0000', address: '1 Old Road' } }), 'VALIDATION_ERROR');
  assert.equal(status(db, p.seller.uid), 'approved');
  assert.equal([...db.data.get('auditLogs').values()].some(entry => entry.action === 'SELLER_DETAILS_EDITED'), false);
});

test('unknown, empty or oversized fields are refused', async () => {
  const { db, p } = await world();
  for (const input of [{}, { status: 'approved' }, { tier: 4 }, { phone: '' }, { name: 'x'.repeat(161) }]) {
    await rejects(updateSellerDetails({ db, uid: p.seller.uid, input }), 'VALIDATION_ERROR');
  }
  assert.equal(status(db, p.seller.uid), 'approved');
});

test('only a seller can use the seller edit service', async () => {
  const { db, p } = await world();
  await rejects(updateSellerDetails({ db, uid: p.buyer.uid, input: { phone: '0800 999 9999' } }), 'SELLER_REQUIRED');
});

test('while pending after an edit, the seller can neither send nor receive Omni', async () => {
  const { db, p } = await world();
  await postAdminAllocation({ db, actorUid: p.admin.uid, recipientAccountNumber: p.buyer.accountNumber, amountOmni: '10', memo: 'seed', idempotencyKey: newKey() });
  await postMemberTransfer({ db, actorUid: p.buyer.uid, recipientAccountNumber: p.seller.accountNumber, amountOmni: '4', memo: 'ok', idempotencyKey: newKey() });

  await updateSellerDetails({ db, uid: p.seller.uid, input: { address: '2 New Road' } });
  await rejects(postMemberTransfer({ db, actorUid: p.buyer.uid, recipientAccountNumber: p.seller.accountNumber, amountOmni: '1', memo: 'blocked', idempotencyKey: newKey() }), 'MEMBER_NOT_ELIGIBLE');
  await rejects(postMemberTransfer({ db, actorUid: p.seller.uid, recipientAccountNumber: p.buyer.accountNumber, amountOmni: '1', memo: 'blocked', idempotencyKey: newKey() }), 'MEMBER_NOT_ELIGIBLE');

  await db.collection('sellers').doc(p.seller.uid).update({ status: 'approved' });
  await postMemberTransfer({ db, actorUid: p.seller.uid, recipientAccountNumber: p.buyer.accountNumber, amountOmni: '1', memo: 'back', idempotencyKey: newKey() });
});

test('route: a verified seller edits and lands in pending; the response says what changed', async () => {
  const { db, p, auth } = await world();
  const res = await post(createSellerDetailsRoute({ db, auth }), mockRequest({ url: '/api/v1/seller-details', token: 'seller', body: { name: 'Sade Seller-Okafor' } }));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.result.status, 'pending');
  assert.equal(status(db, p.seller.uid), 'pending');
});

test('route: an unverified email is refused everywhere that needs an account (403 EMAIL_NOT_VERIFIED)', async () => {
  const { db, p, auth } = await world();
  const edit = await post(createSellerDetailsRoute({ db, auth }), mockRequest({ url: '/api/v1/seller-details', token: 'unverified', body: { name: 'Someone Else' } }));
  assert.equal(edit.statusCode, 403);
  assert.equal(edit.body.error.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(status(db, p.seller.uid), 'approved', 'a refused edit changes nothing');

  const transfer = await post(createTransfersRoute({ db, auth }), mockRequest({
    url: '/api/v1/transfers', token: 'unverified', headers: { 'idempotency-key': newKey() },
    body: { recipientAccountNumber: p.buyer.accountNumber, amountOmni: '1', memo: 'x' }
  }));
  assert.equal(transfer.statusCode, 403);
  assert.equal(transfer.body.error.code, 'EMAIL_NOT_VERIFIED');
});
