/* Tasara auth-estate audit: every user — verification state, block state, email agreement,
   onboarding state. READ ONLY. */
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';

const sa = JSON.parse(readFileSync('service-account-tasara.json', 'utf8'));
if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id });
const auth = getAuth();
const db = getFirestore();

const users = [];
let pageToken;
do {
  const page = await auth.listUsers(100, pageToken);
  for (const u of page.users) users.push(u);
  pageToken = page.pageToken;
} while (pageToken);

console.log(`total auth users: ${users.length}\n`);
for (const u of users) {
  const doc = await db.collection('users').doc(u.uid).get();
  const p = doc.data() || {};
  const blocked = p.accountStatus === 'blocked';
  const onboarding = p.termsAccepted === true ? 'dec-accepted' : (p.role ? 'legacy-no-terms' : 'no-users-doc');
  const emailMismatch = p.email && u.email && String(p.email).toLowerCase() !== String(u.email).toLowerCase();
  console.log([
    u.email || '(no email)',
    u.uid.slice(0, 8),
    `verified=${u.emailVerified}`,
    `disabled=${u.disabled}`,
    `blocked=${blocked}`,
    `role=${p.role || '?'}`,
    onboarding,
    emailMismatch ? `!! PROFILE EMAIL DIFFERS: ${p.email}` : '',
    p.termsVersion ? `terms@${p.termsVersion}` : '',
  ].filter(Boolean).join('  '));
}
