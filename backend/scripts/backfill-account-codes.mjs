import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { createAccountCode, isAccountCode } from '../src/server/account-code.mjs';

const apply = process.argv.includes('--apply');
const projectArgIndex = process.argv.indexOf('--project-id');
const projectId = projectArgIndex >= 0
  ? process.argv[projectArgIndex + 1]
  : process.argv.find(arg => arg.startsWith('--project-id='))?.slice('--project-id='.length);

function connect() {
  if (apply && !projectId) {
    throw new Error('Applying account-code changes requires an explicit --project-id.');
  }
  const expectedProject = projectId || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
  const app = getApps()[0] || initializeApp({
    credential: applicationDefault(),
    ...(expectedProject ? { projectId: expectedProject } : {})
  });
  const actualProject = app.options.projectId || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
  if (expectedProject && actualProject && expectedProject !== actualProject) {
    throw new Error(`Project mismatch: requested ${expectedProject}, connected to ${actualProject}.`);
  }
  if (apply && actualProject !== projectId) {
    throw new Error(`Cannot verify the target Firebase project. Expected ${projectId}, received ${actualProject || '(unknown)'}.`);
  }
  return { app, db: getFirestore(app), actualProject };
}

async function main() {
  const { db, actualProject } = connect();
  const [users, buyers, sellers, registry] = await Promise.all([
    db.collection('users').get(),
    db.collection('buyers').get(),
    db.collection('sellers').get(),
    db.collection('accountNumbers').get()
  ]);

  const owners = new Map();
  for (const doc of registry.docs) {
    const uid = doc.data().uid;
    if (owners.has(doc.id) && owners.get(doc.id) !== uid) {
      throw new Error(`Account-code registry collision: ${doc.id} is assigned to multiple UIDs.`);
    }
    owners.set(doc.id, uid);
  }

  const roleProfiles = new Map([
    ...buyers.docs.map(doc => [doc.id, { collection: 'buyers', data: doc.data() }]),
    ...sellers.docs.map(doc => [doc.id, { collection: 'sellers', data: doc.data() }])
  ]);
  const assignments = [];

  for (const userDoc of users.docs) {
    const user = userDoc.data();
    if (!['buyer', 'seller', 'admin'].includes(user.role)) {
      throw new Error(`Unsupported role for ${userDoc.id}: ${user.role}`);
    }
    const roleProfile = roleProfiles.get(userDoc.id);
    if (user.role !== 'admin' && !roleProfile) {
      throw new Error(`Missing ${user.role} profile for ${userDoc.id}.`);
    }
    const currentCode = isAccountCode(user.accountNumber) ? user.accountNumber : '';
    if (currentCode && owners.get(currentCode) === userDoc.id) continue;
    assignments.push({
      uid: userDoc.id,
      role: user.role,
      roleCollection: roleProfile?.collection || null,
      oldCode: user.accountNumber ?? null
    });
  }

  console.log(`Project: ${actualProject || '(not resolved; dry-run only)'}`);
  console.log(`Profiles scanned: ${users.size}; new codes required: ${assignments.length}`);
  console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`);
  if (!assignments.length) {
    console.log('All existing profiles already have registered account codes.');
    return;
  }

  if (!apply) {
    for (const item of assignments) {
      console.log(`${item.uid}: ${item.oldCode ?? '(none)'} -> [random 8-character letter-leading code]`);
    }
    console.log('No writes made. Run with --apply --project-id=<project-id> to commit after reviewing the target.');
    return;
  }

  for (const item of assignments) {
    await db.runTransaction(async transaction => {
      const userRef = db.collection('users').doc(item.uid);
      const roleRef = item.roleCollection ? db.collection(item.roleCollection).doc(item.uid) : null;
      const walletRef = db.collection('wallets').doc(item.uid);
      const [userSnap, roleSnap, walletSnap] = await Promise.all([
        transaction.get(userRef),
        roleRef ? transaction.get(roleRef) : Promise.resolve(null),
        transaction.get(walletRef)
      ]);
      if (!userSnap.exists) throw new Error(`User ${item.uid} disappeared during backfill.`);
      if (roleRef && !roleSnap.exists) throw new Error(`Role profile ${item.uid} disappeared during backfill.`);
      const current = userSnap.data();
      if (isAccountCode(current.accountNumber)) {
        const currentRegistry = await transaction.get(db.collection('accountNumbers').doc(current.accountNumber));
        if (currentRegistry.exists && currentRegistry.data().uid === item.uid) return;
      }

      let code = '';
      let registryRef = null;
      for (let attempt = 0; attempt < 24; attempt += 1) {
        const candidate = createAccountCode();
        const candidateRef = db.collection('accountNumbers').doc(candidate);
        const candidateSnap = await transaction.get(candidateRef);
        if (!candidateSnap.exists) {
          code = candidate;
          registryRef = candidateRef;
          break;
        }
      }
      if (!code || !registryRef) throw new Error(`Could not reserve a unique account code for ${item.uid}.`);

      const previousCode = current.accountNumber ?? null;
      const legacy = previousCode
        ? (isAccountCode(previousCode)
          ? { legacyAccountCode: previousCode }
          : { legacyAccountNumber: previousCode })
        : {};
      const update = {
        ...legacy,
        accountNumber: code,
        updatedAt: FieldValue.serverTimestamp()
      };
      transaction.create(registryRef, {
        uid: item.uid,
        accountNumber: code,
        createdAt: FieldValue.serverTimestamp()
      });
      transaction.set(userRef, update, { merge: true });
      if (roleRef) transaction.set(roleRef, update, { merge: true });
      if (walletSnap.exists) transaction.set(walletRef, { accountNumber: code, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
    console.log(`${item.uid}: account code assigned.`);
  }

  console.log('Account-code backfill completed. Legacy numeric registry records were preserved.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
