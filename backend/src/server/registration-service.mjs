import { randomUUID } from 'node:crypto';
import { createAccountCode, isAccountCode } from './account-code.mjs';
import { FieldValue } from 'firebase-admin/firestore';
import { errors } from './economy/errors.mjs';
import { walletRef, newWalletDoc } from './economy/store.mjs';

import {
  CURRENT_TERMS_VERSION,
  CURRENT_PRIVACY_VERSION,
  CURRENT_OMNI_POLICY_VERSION
} from './legal-versions.mjs';

export { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION, CURRENT_OMNI_POLICY_VERSION };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;

export function requiredText(value, label, max = 160) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) throw errors.validation(`${label} is required and must be ${max} characters or fewer.`);
  return text;
}

export function isAdultOnDate(dateOfBirth, now = new Date()) {
  if (typeof dateOfBirth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return false;
  const [year, month, day] = dateOfBirth.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return false;
  // Eligibility follows the platform's Nigerian operating timezone, not UTC.
  // This avoids rejecting a member who has reached their birthday in Lagos
  // while the server clock is still on the previous UTC calendar day.
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const today = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  const cutoff = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()));
  return parsed.getTime() <= cutoff.getTime();
}

function normaliseRegistration(input, authRecord, now) {
  const role = input?.role;
  if (!['buyer', 'seller'].includes(role)) throw errors.validation('Choose a valid account type.');
  if (input?.termsAccepted !== true || input?.privacyAccepted !== true || input?.omniAcknowledged !== true) {
    throw errors.validation('You must accept the TASARA Terms and acknowledge the Omni network-use restrictions before registering.');
  }
  const dateOfBirth = String(input?.dateOfBirth || '').trim();
  if (!isAdultOnDate(dateOfBirth, now)) {
    throw errors.validation('TASARA accounts are available only to people aged 18 or older.');
  }
  const email = String(authRecord?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw errors.validation('A valid email address is required.');

  const data = {
    role,
    name: requiredText(input?.name, 'Full name'),
    email,
    phone: requiredText(input?.phone, 'Phone number', 40),
    address: requiredText(input?.address, 'House address', 240),
    dateOfBirth,
    termsVersion: CURRENT_TERMS_VERSION,
    privacyPolicyVersion: CURRENT_PRIVACY_VERSION
  };

  if (role === 'seller') {
    data.businessName = requiredText(input?.businessName, 'Business name');
    data.businessLocation = requiredText(input?.businessLocation, 'Business location', 240);
    const tier = Number(input?.tier);
    if (!Number.isInteger(tier) || tier < 1 || tier > 4) throw errors.validation('Choose a valid Merchant Steward tier.');
    data.tier = tier;
  }
  return data;
}

/**
 * Server-authoritative registration. It allocates the member number and
 * creates the identity/role records atomically. Legal acknowledgements and
 * age eligibility are checked here, not trusted from browser validation.
 */
export async function createMemberRegistration({ db, uid, authRecord, input, now = new Date() }) {
  if (!UID_RE.test(String(uid || ''))) throw errors.unauthenticated('A valid signed-in account is required.');
  const data = normaliseRegistration(input, authRecord, now);
  const userRef = db.collection('users').doc(uid);
  const buyerRef = db.collection('buyers').doc(uid);
  const sellerRef = db.collection('sellers').doc(uid);
  const acceptanceLogRef = db.collection('legalAcceptanceLogs').doc(randomUUID());

  return db.runTransaction(async tx => {
    const [existingUser, existingBuyer, existingSeller] = await Promise.all([
      tx.get(userRef), tx.get(buyerRef), tx.get(sellerRef)
    ]);

    if (existingUser.exists) {
      const existing = existingUser.data();
      if (existing.accountStatus === 'closed') throw errors.forbidden('This account has been closed.', 'ACCOUNT_CLOSED');
      if (existing.accountStatus === 'blocked') throw errors.forbidden('This account is blocked. Contact TASARA support.', 'ACCOUNT_BLOCKED');
      if (existing.role !== data.role) throw errors.conflict('This sign-in account is already registered with a different TASARA role.');
      if (!isAccountCode(existing.accountNumber)) {
        throw errors.conflict('This existing account needs its new TASARA account code assigned before it can use registration again.', 'ACCOUNT_CODE_MIGRATION_REQUIRED');
      }
      return { uid, accountNumber: existing.accountNumber, role: existing.role, created: false };
    }
    if (existingBuyer.exists || existingSeller.exists) {
      throw errors.internal('An incomplete profile already exists for this account. Contact TASARA support.');
    }

    let accountNumber = '';
    let registryRef = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = createAccountCode();
      const candidateRef = db.collection('accountNumbers').doc(candidate);
      const candidateSnapshot = await tx.get(candidateRef);
      if (!candidateSnapshot.exists) {
        accountNumber = candidate;
        registryRef = candidateRef;
        break;
      }
    }
    if (!accountNumber || !registryRef) {
      throw errors.internal('A unique account code could not be reserved. Please retry registration.');
    }

    const timestamp = FieldValue.serverTimestamp();
    const userProfile = {
      name: data.name,
      email: data.email,
      phone: data.phone,
      address: data.address,
      dateOfBirth: data.dateOfBirth,
      role: data.role,
      accountNumber,
      termsAccepted: true,
      termsAcceptedAt: timestamp,
      termsVersion: data.termsVersion,
      privacyPolicyAccepted: true,
      privacyPolicyAcceptedAt: timestamp,
      privacyPolicyVersion: data.privacyPolicyVersion,
      omniUseAcknowledged: true,
      omniUseAcknowledgedAt: timestamp,
      omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION,
      ageConfirmedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    const roleProfile = {
      name: data.name,
      email: data.email,
      phone: data.phone,
      address: data.address,
      accountNumber,
      createdAt: timestamp,
      updatedAt: timestamp
    };

    tx.create(registryRef, { uid, accountNumber, createdAt: timestamp });
    tx.create(userRef, userProfile);
    tx.create(acceptanceLogRef, {
      uid,
      role: data.role,
      termsVersion: data.termsVersion,
      privacyPolicyVersion: data.privacyPolicyVersion,
      omniUsePolicyVersion: CURRENT_OMNI_POLICY_VERSION,
      termsAccepted: true,
      privacyPolicyAccepted: true,
      omniUseAcknowledged: true,
      ageConfirmed: true,
      acceptedAt: timestamp,
      source: 'new-registration'
    });

    // Every account gets its (empty) Omni wallet the moment it registers. A seller's wallet stays
    // switched off until an administrator approves the application.
    tx.create(walletRef(db, uid), newWalletDoc({ ownerUid: uid, accountNumber }));

    if (data.role === 'buyer') {
      tx.create(buyerRef, roleProfile);
    } else {
      tx.create(sellerRef, {
        ...roleProfile,
        businessName: data.businessName,
        businessLocation: data.businessLocation,
        tier: data.tier,
        status: 'pending',
        governmentIdPath: '',
        governmentIdName: '',
        governmentIdType: ''
      });
    }

    return { uid, accountNumber, role: data.role, created: true };
  });
}
