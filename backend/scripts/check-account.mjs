/* Full account check: mickhn07@gmail.com — every layer (auth, Firestore, economy, audit). */
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';

const EMAIL = process.argv[2] || 'mickhn07@gmail.com';
const sa = JSON.parse(readFileSync('service-account-tasara.json', 'utf8'));
if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id });
const auth = getAuth();
const db = getFirestore();
const clean = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v, (k, x) => k.startsWith('_') ? undefined : x), null, 0);

let me;
try { me = await auth.getUserByEmail(EMAIL); } catch (e) { console.log('AUTH: no user found:', e.message); process.exit(0); }
const uid = me.uid;

console.log('=== AUTH ===');
console.log(JSON.stringify({
  email: me.email, uid, displayName: me.displayName,
  emailVerified: me.emailVerified, disabled: me.disabled,
  mfaEnrollments: me.mfaEnrollments?.length ?? 0,
  customClaims: me.customClaims || {},
  createdAt: me.metadata?.createdAt, lastSignInAt: me.metadata?.lastSignInAt,
}, null, 1));

for (const col of ['users', 'buyers', 'sellers', 'wallets']) {
  const snap = await db.collection(col).doc(uid).get();
  console.log(`=== ${col}/${uid} ===`);
  console.log(snap.exists ? JSON.stringify(clean(snap.data()), null, 1) : '(absent)');
}

const since = Timestamp.fromDate(new Date(Date.now() - 60 * 24 * 3600 * 1000));
const audit = await db.collection('auditLogs').where('createdAt', '>=', since).limit(200).get();
const mine = audit.docs.map(d => d.data()).filter(p => p.targetUid === uid || p.actorUid === uid);
console.log(`=== auditLogs involving ${EMAIL} (last 60d, ${mine.length}) ===`);
for (const p of mine) {
  const at = p.createdAt ? new Date(p.createdAt.toMillis()).toISOString() : '?';
  console.log(`${at}  ${p.action}  actor=${(p.actorUid||'').slice(0,8)} target=${(p.targetUid||'').slice(0,8)}  ${p.detail || ''}`);
}
const txn = await db.collection('transactions').where('actorUid', '==', uid).limit(50).get();
if (txn.empty) {
  // postings may be stored under a different key; try wallet-scoped
  const t2 = await db.collection('transactions').where('involvedUids', 'array-contains', uid).limit(50).get().catch(() => null);
  console.log(`=== transactions ===\n(t2=${t2 ? t2.size : 'n/a'})`);
} else {
  for (const d of txn.docs) {
    const p = d.data();
    console.log(`TXN ${p.type || p.transactionType || '?'}  ${p.amountUnits ?? p.amount ?? ''}  ${p.memo || p.note || ''}  ${p.createdAt ? new Date(p.createdAt.toMillis()).toISOString() : ''}`);
  }
}
const legal = await db.collection('legalAcceptanceLogs').where('uid', '==', uid).limit(10).get();
console.log(`=== legalAcceptanceLogs (${legal.size}) ===`);
for (const d of legal.docs) console.log(JSON.stringify(clean(d.data())));
