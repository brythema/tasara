import { getFirebaseServices } from '../firebase/firebase-client.js';
import {
  getCurrentProfile,
  getUserFriendlyAuthError,
  logout,
  observeAuth,
  refreshEmailVerification,
  sendVerificationEmail
} from '../firebase/auth.js';
import { ROLES } from '../firebase/constants.js';

const DASHBOARD_BY_ROLE = {
  [ROLES.BUYER]: 'dashboard-buyer.html',
  [ROLES.SELLER]: 'dashboard-seller.html',
  [ROLES.ADMIN]: 'dashboard-admin.html'
};
const RESEND_COOLDOWN_SECONDS = 60;

const $ = id => document.getElementById(id);
const errorBox = $('verifyError');
const statusBox = $('verifyStatus');

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.add('show');
  statusBox.hidden = true;
}

function showStatus(message) {
  statusBox.textContent = message;
  statusBox.hidden = false;
  errorBox.classList.remove('show');
}

async function goToDashboard(services) {
  const profile = await getCurrentProfile(services);
  window.location.replace(profile && DASHBOARD_BY_ROLE[profile.role] ? DASHBOARD_BY_ROLE[profile.role] : 'login.html');
}

function startResendCooldown(button) {
  let remaining = RESEND_COOLDOWN_SECONDS;
  button.disabled = true;
  const tick = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      window.clearInterval(tick);
      button.disabled = false;
      button.textContent = 'Send the email again';
    } else {
      button.textContent = `Send again in ${remaining}s`;
    }
  }, 1000);
}

try {
  const services = getFirebaseServices();
  const continueButton = $('verifyContinue');
  const resendButton = $('verifyResend');

  async function check({ announce }) {
    const user = services.auth.currentUser;
    if (!user) return;
    try {
      if (await refreshEmailVerification(user)) return goToDashboard(services);
      if (announce) showError('Your email is not confirmed yet. Open the link in the message we sent, then try again.');
    } catch (error) {
      if (announce) showError(getUserFriendlyAuthError(error));
    }
  }

  observeAuth(services, user => {
    if (!user) return window.location.replace('login.html');
    if (user.emailVerified) return goToDashboard(services);
    $('verifyEmail').textContent = user.email;
  }, { requireVerified: false });

  continueButton.addEventListener('click', async () => {
    continueButton.disabled = true;
    await check({ announce: true });
    continueButton.disabled = false;
  });

  resendButton.addEventListener('click', async () => {
    const user = services.auth.currentUser;
    if (!user) return;
    try {
      await sendVerificationEmail(user);
      showStatus(`Confirmation email sent to ${user.email}.`);
      startResendCooldown(resendButton);
    } catch (error) {
      showError(getUserFriendlyAuthError(error));
    }
  });

  $('verifySignOut').addEventListener('click', async event => {
    event.preventDefault();
    await logout(services);
    window.location.replace('login.html');
  });

  // Coming back from the inbox: check again without making the person press anything.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check({ announce: false });
  });
} catch (error) {
  console.error(error);
  showError(error && error.message ? error.message : 'Firebase is not connected yet.');
}
