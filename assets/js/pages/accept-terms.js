import { getFirebaseServices } from '../firebase/firebase-client.js';
import { getCurrentProfile, hasCurrentLegalAcceptance, observeAuth, logout } from '../firebase/auth.js';

const REDIRECTS = Object.freeze({
  buyer: 'dashboard-buyer.html',
  seller: 'dashboard-seller.html',
  admin: 'dashboard-admin.html'
});

function showError(message) {
  const box = document.getElementById('acceptError');
  box.textContent = message || 'The acceptance could not be saved. Please try again.';
  box.classList.add('show');
  document.getElementById('acceptSuccess').hidden = true;
}

function redirectFor(profile) {
  const target = REDIRECTS[profile?.role];
  if (target) window.location.replace(target);
  else window.location.replace('login.html');
}

/* Contact details missing from the profile (an account whose registration never completed) are
   required here: the server refuses the acceptance without them. Only the blank fields appear. */
const CONTACT_INPUTS = [
  ['name', 'acceptNameField', 'acceptName'],
  ['phone', 'acceptPhoneField', 'acceptPhone'],
  ['address', 'acceptAddressField', 'acceptAddress']
];

const onReady = fn => document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', fn)
  : fn();

onReady(async () => {
  const submit = document.getElementById('acceptSubmit');
  const dob = document.getElementById('acceptDob');
  let services;
  let profile;
  let requiredDetails = [];
  let activeUser = null;
  let loading = false;
  try {
    services = getFirebaseServices();
    observeAuth(services, async user => {
      if (!user) return window.location.replace('login.html');
      if (loading || (activeUser && activeUser.uid === user.uid && profile)) return;
      loading = true;
      activeUser = user;
      try {
        profile = await getCurrentProfile(services);
        if (!profile) return window.location.replace('login.html');
        if (hasCurrentLegalAcceptance(profile)) return redirectFor(profile);
        requiredDetails = CONTACT_INPUTS.filter(([key]) => !String(profile[key] ?? '').trim());
        if (requiredDetails.length) {
          document.getElementById('acceptDetails').hidden = false;
          for (const [, fieldId] of requiredDetails) document.getElementById(fieldId).hidden = false;
        }
        if (profile.dateOfBirth) {
          dob.value = profile.dateOfBirth;
          dob.readOnly = true;
          dob.disabled = true;
          dob.setAttribute('aria-readonly', 'true');
          dob.setAttribute('aria-disabled', 'true');
        }
      } catch (error) {
        showError(error.message);
      } finally {
        loading = false;
      }
    });
  } catch (error) {
    showError(error.message || 'TASARA could not connect to the account service.');
  }

  submit?.addEventListener('click', async () => {
    const termsAccepted = document.getElementById('acceptTermsCheck').checked;
    const privacyAccepted = document.getElementById('acceptPrivacyCheck').checked;
    const omniAcknowledged = document.getElementById('acceptOmniCheck').checked;
    const ageConfirmed = document.getElementById('acceptAgeCheck').checked;
    const details = {};
    for (const [key, , inputId] of requiredDetails) details[key] = document.getElementById(inputId).value.trim();
    if (Object.values(details).some(value => !value)) {
      return showError('Enter your full name, phone number and house address before continuing.');
    }
    if (!dob.value || !termsAccepted || !privacyAccepted || !omniAcknowledged || !ageConfirmed) {
      return showError('Enter or confirm your date of birth and tick all four required acknowledgements before continuing.');
    }
    if (!services?.auth?.currentUser || !profile) return showError('Your sign-in session is not ready. Sign in again.');

    submit.disabled = true;
    submit.textContent = 'Recording acceptance…';
    document.getElementById('acceptError').classList.remove('show');
    try {
      const token = await services.auth.currentUser.getIdToken();
      const response = await fetch('/api/v1/accept-terms', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          termsAccepted,
          privacyAccepted,
          omniAcknowledged,
          ageConfirmed,
          dateOfBirth: dob.value,
          ...details
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error?.message || 'TASARA could not record your acceptance. Please try again.');
      document.getElementById('acceptSuccess').textContent = 'Your acceptance has been recorded. Opening your dashboard…';
      document.getElementById('acceptSuccess').hidden = false;
      redirectFor({ role: payload.result?.role || profile.role });
    } catch (error) {
      showError(error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = 'Accept and continue';
    }
  });

  document.getElementById('acceptSignOut')?.addEventListener('click', async () => {
    try { if (services) await logout(services); } finally { window.location.replace('login.html'); }
  });
});
