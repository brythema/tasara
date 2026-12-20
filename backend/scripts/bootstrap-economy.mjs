/* One-time set-up of the Omni wallet: creates the treasury wallet holding the first 10,000 Omni and
   the first permanent SUPPLY record. Refuses to run twice.

   Usage (from backend/):
     npm run bootstrap:economy -- --confirm

   Later increases of the supply are done by an administrator on the Treasury page. */

import { getAdminServices, resolveProjectId } from '../src/server/firebase-admin.mjs';
import { initialiseEconomy } from '../src/server/economy/supply-service.mjs';
import { INITIAL_SUPPLY_OMNI } from '../src/server/economy/constants.mjs';

const confirmed = process.argv.slice(2).includes('--confirm');
console.log('TASARA Omni set-up');
console.log('  Project :', resolveProjectId() || '(not set — check FIREBASE_PROJECT_ID / ADC)');
console.log('  Amount  :', `${INITIAL_SUPPLY_OMNI} Omni into the treasury`);

if (!confirmed) {
  console.error('\nPass --confirm to run.');
  process.exit(2);
}

try {
  const { db } = getAdminServices();
  const receipt = await initialiseEconomy({ db });
  console.log('\nDone. Treasury now holds', receipt.balances.to / 1000, 'Omni.');
} catch (error) {
  console.error('\nSet-up failed:', error && error.message ? error.message : error);
  process.exit(1);
}
