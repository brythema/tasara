// Throwaway verification for the 2026-10-08 admin provisioning.
// Run: node verify-admin.mjs  (exit 0 only if every check passes)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeTasaraAdmin } from './src/server/firebase-admin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serviceAccount = JSON.parse(
  fs.readFileSync(path.join(here, 'service-account-tasara.json'), 'utf8')
);
const app = initializeTasaraAdmin({ serviceAccount });
const adminAuth = getAuth(app);
const adminDb = getFirestore(app);

const failures = [];
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(label);
}

// 1. New admin auth user exists with the claims.
// firebase-admin 14.x exposes the claims string as `customClaims` (v5-era
// builds used `customAttributes`); normalize both shapes.
function claimsOf(user) {
  const raw = user?.customClaims ?? user?.customAttributes;
  if (!raw) return null;
  return typeof raw === 'string' ? raw : JSON.stringify(raw);
}
function claimsMatch(user, want) {
  const got = claimsOf(user);
  if (!got) return false;
  try {
    const g = JSON.parse(got);
    const w = JSON.parse(want);
    return JSON.stringify(g, Object.keys(w)) === JSON.stringify(w, Object.keys(w));
  } catch {
    return false;
  }
}
const expectedClaims = JSON.stringify({ admin: true, role: 'admin' });

const nu = await adminAuth.getUserByEmail('tasaraafrica@gmail.com');
check('new admin auth user exists', !!nu, `uid=${nu?.uid ?? 'n/a'}`);
check('new admin custom claims', claimsMatch(nu, expectedClaims), `claims=${claimsOf(nu) ?? 'missing'}`);

// 2. New admin Firestore users doc.
const doc = await adminDb.collection('users').doc(nu.uid).get();
check('new admin users doc exists', doc.exists, doc.data()?.email ?? 'missing');
check(
  'new admin users doc role = admin',
  doc.data()?.role === 'admin',
  `role=${doc.data()?.role ?? 'missing'} name=${doc.data()?.name ?? ''}`
);

// 3. Original admin untouched.
const old = await adminAuth.getUserByEmail('brythema@gmail.com');
check(
  'original admin claims intact',
  claimsMatch(old, expectedClaims),
  `claims=${claimsOf(old) ?? 'missing'}`
);
const oldDoc = await adminDb.collection('users').doc(old.uid).get();
check(
  'original admin users doc role = admin',
  oldDoc.data()?.role === 'admin',
  `role=${oldDoc.data()?.role ?? 'missing'}`
);

// 4. Both users are enabled (v14 exposes `disabled`, not `enabled`).
check('new admin enabled', nu.disabled !== true);
check('original admin enabled', old.disabled !== true);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll admin-provisioning checks passed.');
