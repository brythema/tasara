import { doc, writeBatch, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { COLLECTIONS } from './constants.js';

/* Profile identity fields live in users/{uid}; the role register mirrors them.
   Use one atomic Firestore batch so an interrupted request cannot leave the
   dashboard and administrator register showing different profile details. */
const PERSONAL_FIELDS = ['name', 'phone', 'address'];
const SELLER_BUSINESS_FIELDS = ['businessName', 'businessLocation'];

function cleanedStrings(source, keys) {
  const out = {};
  for (const key of keys) if (typeof source[key] === 'string' && source[key].trim()) out[key] = source[key].trim();
  return out;
}
function roleCollection(role) {
  if (role === 'buyer') return COLLECTIONS.BUYERS;
  if (role === 'seller') return COLLECTIONS.SELLERS;
  throw new Error('Role must be buyer or seller.');
}

/* A buyer edits their own details. Sellers cannot write their own record: their edits go through
   the server (updateSellerDetails) so they return to review. */
export async function saveMyDetails({ db, uid, changes }) {
  const personal = cleanedStrings(changes, PERSONAL_FIELDS);
  if (!Object.keys(personal).length) throw new Error('Nothing to save.');

  const batch = writeBatch(db);
  const update = { ...personal, updatedAt: serverTimestamp() };
  batch.update(doc(db, COLLECTIONS.USERS, uid), update);
  batch.update(doc(db, COLLECTIONS.BUYERS, uid), update);
  await batch.commit();
}

export async function saveRecordDetails({ db, uid, role, changes }) {
  const personal = cleanedStrings(changes, PERSONAL_FIELDS);
  const hasPersonal = Object.keys(personal).length;
  const roleUpdate = { ...personal, updatedAt: serverTimestamp() };
  if (role === 'seller') {
    Object.assign(roleUpdate, cleanedStrings(changes, SELLER_BUSINESS_FIELDS));
    const tier = Number(changes.tier);
    if (Number.isInteger(tier) && tier >= 1 && tier <= 4) roleUpdate.tier = tier;
  }
  if (!hasPersonal && Object.keys(roleUpdate).length === 1 && roleUpdate.updatedAt) throw new Error('Nothing to save.');

  const batch = writeBatch(db);
  if (hasPersonal) batch.update(doc(db, COLLECTIONS.USERS, uid), { ...personal, updatedAt: serverTimestamp() });
  batch.update(doc(db, roleCollection(role), uid), roleUpdate);
  await batch.commit();
}
