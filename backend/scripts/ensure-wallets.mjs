/* One-time backfill: give every existing non-admin member an empty, active Omni wallet.

   Registration in this build creates the wallet atomically, so members registered before the
   wallet existed have none. This creates wallets/{uid} (empty, active) for every users/{uid}
   whose role is buyer or seller and who has no wallet yet. Administrators share the treasury
   (wallets/_treasury), which bootstrap:economy creates, so they are skipped.

   It is idempotent: existing wallets are never touched. Dry-run by default.

   Usage (from backend/, with ADC / service account for the target project):
     node scripts/ensure-wallets.mjs                                # dry run
     node scripts/ensure-wallets.mjs --apply --project-id tasara-2c9f4e
*/
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { walletRef, newWalletDoc } from '../src/server/economy/store.mjs';

const apply = process.argv.includes('--apply');
const projectArgIndex = process.argv.indexOf('--project-id');
const projectId = projectArgIndex >= 0
  ? process.argv[projectArgIndex + 1]
  : process.argv.find(arg => arg.startsWith('--project-id='))?.slice('--project-id='.length);

function connect() {
  if (apply && !projectId) throw new Error('Applying wallet backfill requires an explicit --project-id.');
  const expectedProject = projectId || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
  const app = getApps()[0] || initializeApp({
    credential: applicationDefault(),
    ...(expectedProject ? { projectId: expectedProject } : {})
  });
  const actualProject = app.options.projectId || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
  if (expectedProject && actualProject && expectedProject !== actualProject) {
    throw new Error(`Project mismatch: requested ${expectedProject}, connected to ${actualProject}.`);
  }
  return { db: getFirestore(app), actualProject: actualProject || '(not resolved)' };
}

async function main() {
  const { db, actualProject } = connect();
  const users = await db.collection('users').get();
  const wallets = await db.collection('wallets').get();
  const existingWalletUids = new Set(wallets.docs.map(d => d.id));

  const targets = [];
  for (const doc of users.docs) {
    const user = doc.data();
    if (user.role === 'admin') continue; // admins share the treasury; created by bootstrap:economy
    if (!['buyer', 'seller'].includes(user.role)) continue;
    if (existingWalletUids.has(doc.id)) continue; // already has a wallet
    targets.push({ uid: doc.id, role: user.role, accountNumber: user.accountNumber ?? null });
  }

  console.log(`Project: ${actualProject}`);
  console.log(`Members without a wallet: ${targets.length}`);
  console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`);
  if (!targets.length) {
    console.log('Every member already has a wallet. Nothing to do.');
    return;
  }

  if (!apply) {
    for (const t of targets) console.log(`  ${t.uid.slice(0, 10)}… role=${t.role} acct=${t.accountNumber ?? '(none)'} -> will create empty active wallet`);
    console.log('No writes made. Run with --apply --project-id=<project-id> to create them.');
    return;
  }

  for (const t of targets) {
    await walletRef(db, t.uid).set(newWalletDoc({ ownerUid: t.uid, accountType: 'member', accountNumber: t.accountNumber }));
    console.log(`  ${t.uid.slice(0, 10)}… wallet created (empty, active).`);
  }
  console.log('Wallet backfill complete.');
}

main().catch(error => {
  console.error(error && error.message ? error.message : error);
  process.exitCode = 1;
});
