/* Mark emailVerified=true ONLY for active, unverified, non-blocked, non-test users.
   Read target list first (defensive re-check), then apply, then verify. */
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';

const sa = JSON.parse(readFileSync('service-account-tasara.json', 'utf8'));
if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id });
const auth = getAuth();
const db = getFirestore();

const all = [];
let pageToken;
do {
  const page = await auth.listUsers(100, pageToken);
  for (const u of page.users) all.push(u);
  pageToken = page.pageToken;
} while (pageToken);

const targets = [];
for (const u of all) {
  if (u.emailVerified) continue;                       // already verified
  if (u.disabled) continue;                            // disabled
  if (String(u.email || '').toLowerCase().startsWith('brythema+exp')) continue; // test accounts
  const p = (await db.collection('users').doc(u.uid).get()).data() || {};
  if (p.accountStatus === 'blocked') continue;        // intentionally blocked
  targets.push({ uid: u.uid, email: u.email, role: p.role || '?' });
}

console.log(`marking ${targets.length} account(s) verified:`);
for (const t of targets) {
  await auth.updateUser(t.uid, { emailVerified: true });
  console.log(`  ${t.email}  (${t.role})`);
}

// verify
console.log('\nverification pass:');
for (const t of targets) {
  const now = await auth.getUser(t.uid);
  console.log(`  ${t.email} verified=${now.emailVerified}`);
}
console.log('\ndone.');
