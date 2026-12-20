/* Seller self-service edits. A seller's profile is only ever changed through this service, and
   every real change puts the account back into review: the seller cannot send or receive Omni
   until an administrator approves the edited details again, so administrators always see what
   changed. Personal fields live in users/{uid} and are mirrored on the seller record; the change
   and the audit entry commit together. */

import { FieldValue } from 'firebase-admin/firestore';
import { errors } from './economy/errors.mjs';
import { AUDIT_ACTION } from './economy/constants.mjs';
import { writeAudit } from './economy/audit.mjs';
import { auditCollection } from './economy/store.mjs';
import { requiredText } from './registration-service.mjs';
import { COLLECTIONS, SELLER_STATUSES } from '../shared/constants.mjs';

const PERSONAL_FIELDS = [
  ['name', 'Full name', 160],
  ['phone', 'Phone number', 40],
  ['address', 'House address', 240]
];
const BUSINESS_FIELDS = [
  ['businessName', 'Business name', 160],
  ['businessLocation', 'Business location', 240]
];
const FIELDS = [...PERSONAL_FIELDS, ...BUSINESS_FIELDS];
const PERSONAL_KEYS = new Set(PERSONAL_FIELDS.map(([key]) => key));

export async function updateSellerDetails({ db, uid, input }) {
  const allowed = new Set(FIELDS.map(([key]) => key));
  const submitted = Object.keys(input || {});
  if (!submitted.length || submitted.some(key => !allowed.has(key))) {
    throw errors.validation('Send only your name, phone, address, business name and business location.');
  }

  const values = {};
  for (const [key, label, max] of FIELDS) {
    if (key in input) values[key] = requiredText(input[key], label, max);
  }

  const userRef = db.collection(COLLECTIONS.USERS).doc(uid);
  const sellerRef = db.collection(COLLECTIONS.SELLERS).doc(uid);

  return db.runTransaction(async transaction => {
    const [userSnap, sellerSnap] = await Promise.all([transaction.get(userRef), transaction.get(sellerRef)]);
    if (!userSnap.exists || !sellerSnap.exists || userSnap.data().role !== 'seller') {
      throw errors.forbidden('Only a seller account can edit seller details.', 'SELLER_REQUIRED');
    }
    const user = userSnap.data();
    const seller = sellerSnap.data();

    const changed = Object.keys(values).filter(key => values[key] !== (PERSONAL_KEYS.has(key) ? user[key] : seller[key]));
    if (!changed.length) throw errors.validation('Nothing was changed.');

    const edits = Object.fromEntries(changed.map(key => [key, values[key]]));
    const personal = Object.fromEntries(changed.filter(key => PERSONAL_KEYS.has(key)).map(key => [key, values[key]]));
    const now = FieldValue.serverTimestamp();

    if (Object.keys(personal).length) transaction.update(userRef, { ...personal, updatedAt: now });
    transaction.update(sellerRef, { ...edits, status: SELLER_STATUSES.PENDING, updatedAt: now });
    writeAudit(transaction, auditCollection(db), {
      action: AUDIT_ACTION.SELLER_DETAILS_EDITED,
      actorUid: uid,
      targetUid: uid,
      detail: `Seller edited ${changed.join(', ')}; account returned to pending (was ${seller.status}).`
    });

    return { status: SELLER_STATUSES.PENDING, previousStatus: seller.status, changed };
  });
}
