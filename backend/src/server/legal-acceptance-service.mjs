import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { errors } from './economy/errors.mjs';
import { isAdultOnDate, requiredText } from './registration-service.mjs';

import {
  CURRENT_TERMS_VERSION,
  CURRENT_PRIVACY_VERSION,
  CURRENT_OMNI_POLICY_VERSION
} from './legal-versions.mjs';

export { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION, CURRENT_OMNI_POLICY_VERSION };

/* Contact details are collected at registration, under the same limits. An account whose registration
   never reached the server has none on file, so this required update is where the member must supply
   them before the dashboard opens. Only blank fields are asked for and written: details already on
   record are not changed here (the dashboard editor does that). Administrators keep no contact record. */
const CONTACT_FIELDS = [
  { field: 'name', label: 'Full name', max: 160 },
  { field: 'phone', label: 'Phone number', max: 40 },
  { field: 'address', label: 'House address', max: 240 }
];

export function missingContactDetails(profile, input) {
  const details = {};
  if (!['buyer', 'seller'].includes(profile.role)) return details;
  for (const { field, label, max } of CONTACT_FIELDS) {
    if (!String(profile[field] ?? '').trim()) details[field] = requiredText(input?.[field], label, max);
  }
  return details;
}

export async function recordLegalAcceptance({ db, uid, input, now = new Date() }) {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(String(uid || ''))) {
    throw errors.unauthenticated('A valid signed-in account is required.');
  }
  if (input?.termsAccepted !== true || input?.privacyAccepted !== true || input?.omniAcknowledged !== true || input?.ageConfirmed !== true) {
    throw errors.validation('Confirm your age and accept the TASARA Terms, Privacy Policy and Omni network-use restriction.');
  }

  const userRef = db.collection('users').doc(uid);
  const auditRef = db.collection('legalAcceptanceLogs').doc(randomUUID());
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(userRef);
    if (!snapshot.exists) throw errors.notFound('Your TASARA profile could not be found.', 'MEMBER_NOT_FOUND');
    const profile = snapshot.data();
    if (!['buyer', 'seller', 'admin'].includes(profile.role)) {
      throw errors.forbidden('This account does not have an eligible TASARA role.');
    }

    // Read the role register before any write: a Firestore transaction reads first, then writes.
    const roleRecord = profile.role === 'admin'
      ? null
      : await tx.get(db.collection(profile.role === 'seller' ? 'sellers' : 'buyers').doc(uid));

    const existingDob = String(profile.dateOfBirth || '').trim();
    const submittedDob = String(input.dateOfBirth || '').trim();
    if (existingDob && submittedDob && submittedDob !== existingDob) {
      throw errors.validation('The date of birth already recorded on your account cannot be changed on this page. Contact TASARA Support for a correction.');
    }
    const dateOfBirth = existingDob || submittedDob;
    if (!isAdultOnDate(dateOfBirth, now)) {
      throw errors.validation('TASARA accounts are available only to people aged 18 or older.');
    }

    const alreadyCurrent = profile.termsAccepted === true
      && profile.termsVersion === CURRENT_TERMS_VERSION
      && profile.privacyPolicyAccepted === true
      && profile.privacyPolicyVersion === CURRENT_PRIVACY_VERSION
      && profile.omniUseAcknowledged === true
      && profile.omniUsePolicyVersion === CURRENT_OMNI_POLICY_VERSION;
    const contact = missingContactDetails(profile, input);
    if (alreadyCurrent && !Object.keys(contact).length) return { accepted: true, alreadyCurrent: true, role: profile.role };

    const acceptedAt = FieldValue.serverTimestamp();
    tx.update(userRef, {
      ...contact,
      dateOfBirth,
      ageConfirmedAt: acceptedAt,
      termsAccepted: true,
      termsAcceptedAt: acceptedAt,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyPolicyAccepted: true,
      privacyPolicyAcceptedAt: acceptedAt,
      privacyPolicyVersion: CURRENT_PRIVACY_VERSION,
      omniUseAcknowledged: true,
      omniUseAcknowledgedAt: acceptedAt,
      omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION,
      updatedAt: acceptedAt
    });
    // The role register mirrors the member's contact details (see profile-edits.js); fill both together.
    if (roleRecord?.exists && Object.keys(contact).length) {
      tx.update(roleRecord.ref, { ...contact, updatedAt: acceptedAt });
    }
    tx.create(auditRef, {
      uid,
      role: profile.role,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyPolicyVersion: CURRENT_PRIVACY_VERSION,
      omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION,
      termsAccepted: true,
      privacyPolicyAccepted: true,
      omniUseAcknowledged: true,
      ageConfirmed: true,
      acceptedAt,
      source: 'member-reacceptance'
    });
    return { accepted: true, alreadyCurrent: false, role: profile.role };
  });
}
