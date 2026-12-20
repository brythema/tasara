import { getFirebaseServices } from '../firebase/firebase-client.js';
import { getUserFriendlyAuthError, registerBuyer, registerSeller } from '../firebase/auth.js';
import { SELLER_TIERS, getSellerTier } from '../firebase/tiers.js';

function showError(box, message) {
  box.textContent = message;
  box.classList.add('show');
}
function clearError(box) { box.classList.remove('show'); box.textContent = ''; }
function setBusy(button, busy, text) {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = text;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || button.textContent;
  }
}

// Module scripts evaluate after the document is parsed, but a dependency's
// top-level await can let DOMContentLoaded fire first — so never rely on it.
const onReady = fn => (document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', fn)
  : fn());

onReady(async () => {
  const tabBuyer = document.getElementById('tabBuyer');
  const tabSeller = document.getElementById('tabSeller');
  const buyerPanel = document.getElementById('buyerPanel');
  const sellerPanel = document.getElementById('sellerPanel');
  const stageTitle = document.getElementById('stageTitle');
  const stageSub = document.getElementById('stageSub');
  const loopCaption = document.getElementById('loopCaption');

  // Match the authoritative backend's Africa/Lagos calendar date so users
  // travelling or browsing in another timezone are not rejected early/late.
  const lagosParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const lagosDate = Object.fromEntries(lagosParts.map(part => [part.type, part.value]));
  const ageCutoff = new Date(Date.UTC(Number(lagosDate.year) - 18, Number(lagosDate.month) - 1, Number(lagosDate.day)));
  const latestEligibleDate = `${ageCutoff.getUTCFullYear()}-${String(ageCutoff.getUTCMonth() + 1).padStart(2, '0')}-${String(ageCutoff.getUTCDate()).padStart(2, '0')}`;
  ['bDob', 'sDob'].forEach(id => { const input = document.getElementById(id); if (input) input.max = latestEligibleDate; });
  const isAdultDate = value => Boolean(value && value <= latestEligibleDate);

  function showBuyer() {
    tabBuyer.classList.add('active');
    tabBuyer.setAttribute('aria-selected', 'true');
    tabSeller.classList.remove('active');
    tabSeller.setAttribute('aria-selected', 'false');
    buyerPanel.style.display = 'block';
    sellerPanel.style.display = 'none';
    stageTitle.textContent = 'Join TASARA';
    stageSub.textContent = 'Create a free buyer account and connect with the TASARA buyers community on Telegram.';
    loopCaption.innerHTML = 'A System Participant account gets you into the network immediately — <b>simple, direct, connected.</b>';
  }

  function showSeller() {
    tabSeller.classList.add('active');
    tabSeller.setAttribute('aria-selected', 'true');
    tabBuyer.classList.remove('active');
    tabBuyer.setAttribute('aria-selected', 'false');
    sellerPanel.style.display = 'block';
    buyerPanel.style.display = 'none';
    stageTitle.textContent = 'Become a Merchant Steward';
    stageSub.textContent = 'Register your business, choose your seller tier, confirm your email, upload your ID, and submit for Administrator approval.';
    loopCaption.innerHTML = 'Every Merchant Steward is reviewed before access is granted — <b>your standing is verified, not assumed.</b>';
  }

  tabBuyer?.addEventListener('click', showBuyer);
  tabSeller?.addEventListener('click', showSeller);
  if (new URLSearchParams(window.location.search).get('role') === 'seller') showSeller();

  // Seller tiers are rendered from one canonical browser-side definition.
  const tierList = document.getElementById('tierList');
  if (tierList) {
    tierList.innerHTML = Object.values(SELLER_TIERS).map(tier => `
      <label class="tier">
        <input type="radio" name="tier" value="${tier.id}" required>
        <div class="tier-body">
          <div class="tier-num">Tier ${tier.id}</div>
          <div class="tier-name">${tier.name}</div>
          <div class="tier-simple">${tier.label}</div>
          <div class="tier-stats"><span><b>${tier.stakeDisplay}</b> stake</span></div>
          <div class="tier-scope">${tier.scope}</div>
        </div>
      </label>
    `).join('');
  }

  let services;
  try {
    services = getFirebaseServices();
  } catch (error) {
    document.getElementById('firebaseNote')?.classList.add('show');
    console.warn(error);
  }

  const buyerForm = document.getElementById('buyerForm');
  const buyerError = document.getElementById('buyerError');
  buyerForm?.addEventListener('submit', async event => {
    event.preventDefault();
    clearError(buyerError);
    if (!services) return showError(buyerError, 'Firebase is not connected yet. Add the Firebase web configuration first.');
    if (!isAdultDate(document.getElementById('bDob').value)) return showError(buyerError, 'You must be at least 18 years old to register.');
    if (!document.getElementById('bTerms').checked || !document.getElementById('bPrivacy').checked || !document.getElementById('bOmni').checked) return showError(buyerError, 'Please accept the TASARA Terms, acknowledge the Privacy Policy, and accept the Omni network-use restriction.');
    const button = buyerForm.querySelector('button[type="submit"]');
    setBusy(button, true, 'Creating account…');
    try {
      await registerBuyer({
        ...services,
        name: document.getElementById('bName').value,
        email: document.getElementById('bEmail').value,
        phone: document.getElementById('bPhone').value,
        address: document.getElementById('bAddress').value,
        password: document.getElementById('bPassword').value,
        dateOfBirth: document.getElementById('bDob').value,
        termsAccepted: document.getElementById('bTerms').checked,
        privacyAccepted: document.getElementById('bPrivacy').checked,
        omniAcknowledged: document.getElementById('bOmni').checked
      });
      window.location.replace('dashboard-buyer.html');
    } catch (error) {
      showError(buyerError, getUserFriendlyAuthError(error));
      setBusy(button, false);
    }
  });

  const panels = [...document.querySelectorAll('.step-panel')];
  const dots = [...document.querySelectorAll('.stepper .dot')];
  const stepLabel = document.getElementById('stepLabel');
  const stepBack = document.getElementById('stepBack');
  const stepNext = document.getElementById('stepNext');
  const stepSubmit = document.getElementById('stepSubmit');
  const sellerError = document.getElementById('sellerError');
  const sellerForm = document.getElementById('sellerForm');
  const totalSteps = 3;
  const labels = { 1: 'Your details', 2: 'Choose your tier', 3: 'Verification' };
  let current = 1;

  function renderStep() {
    panels.forEach(panel => panel.classList.toggle('active', Number(panel.dataset.panel) === current));
    dots.forEach(dot => dot.classList.toggle('done', Number(dot.dataset.step) <= current));
    stepLabel.innerHTML = `Step <b>${current} of ${totalSteps}</b> — ${labels[current]}`;
    stepBack.style.display = current === 1 ? 'none' : 'inline-flex';
    stepNext.style.display = current === totalSteps ? 'none' : 'inline-flex';
    stepSubmit.style.display = current === totalSteps ? 'inline-flex' : 'none';
    const legalBlock = document.getElementById('sellerLegalAcceptance');
    if (legalBlock) legalBlock.style.display = current === totalSteps ? 'grid' : 'none';
    ['sTerms', 'sPrivacy', 'sOmni'].forEach(id => { const check = document.getElementById(id); if (check) check.required = current === totalSteps; });
    clearError(sellerError);
  }

  function validateStep() {
    const panel = document.querySelector(`.step-panel[data-panel="${current}"]`);
    if (!panel) return true;
    const inputs = panel.querySelectorAll('input[required]');
    for (const input of inputs) {
      if (input.type === 'radio') {
        if (!panel.querySelector(`input[name="${input.name}"]:checked`)) return false;
      } else if (input.type === 'checkbox') {
        if (!input.checked) return false;
      } else if (!input.value.trim()) return false;
    }
    if (current === 1) {
      if (!isAdultDate(document.getElementById('sDob').value)) return false;
      const pass = document.getElementById('sPassword').value;
      const confirm = document.getElementById('sPasswordConfirm').value;
      if (pass.length < 8 || confirm.length < 8 || pass !== confirm) return false;
    }
    return true;
  }

  stepNext?.addEventListener('click', () => {
    if (!validateStep()) {
      showError(sellerError, current === 2 ? 'Please choose a tier before continuing.' : 'Please complete this step.');
      return;
    }
    current = Math.min(totalSteps, current + 1);
    renderStep();
  });
  stepBack?.addEventListener('click', () => { current = Math.max(1, current - 1); renderStep(); });

  sellerForm?.addEventListener('submit', async event => {
    event.preventDefault();
    if (current !== totalSteps) {
      if (!validateStep()) { showError(sellerError, 'Please complete this step.'); return; }
      current = Math.min(totalSteps, current + 1);
      renderStep();
      return;
    }
    if (!validateStep()) { showError(sellerError, current === 3 ? 'Please tick all three required acknowledgements.' : 'Please complete all three steps.'); return; }
    if (!isAdultDate(document.getElementById('sDob').value)) { showError(sellerError, 'You must be at least 18 years old to apply.'); return; }
    if (!document.getElementById('sTerms').checked || !document.getElementById('sPrivacy').checked || !document.getElementById('sOmni').checked) { showError(sellerError, 'Please accept the TASARA Terms, acknowledge the Privacy Policy, and accept the Omni network-use restriction.'); return; }
    if (!services) { showError(sellerError, 'Firebase is not connected yet. Add the Firebase web configuration first.'); return; }

    let tier;
    try {
      tier = getSellerTier(document.querySelector('input[name="tier"]:checked')?.value);
    } catch (_) {
      showError(sellerError, 'Please choose a valid seller tier.');
      return;
    }
    const button = stepSubmit;
    clearError(sellerError);
    setBusy(button, true, 'Submitting…');

    try {
      await registerSeller({
          ...services,
          name: document.getElementById('sName').value,
          email: document.getElementById('sEmail').value,
          phone: document.getElementById('sPhone').value,
          address: document.getElementById('sAddress').value,
          dateOfBirth: document.getElementById('sDob').value,
          termsAccepted: document.getElementById('sTerms').checked,
          privacyAccepted: document.getElementById('sPrivacy').checked,
          omniAcknowledged: document.getElementById('sOmni').checked,
          businessName: document.getElementById('sBizName').value,
          businessLocation: document.getElementById('sBizLocation').value,
          tier: tier.id,
          password: document.getElementById('sPassword').value
      });

      window.location.replace('dashboard-seller.html');
    } catch (error) {
      showError(sellerError, getUserFriendlyAuthError(error));
      setBusy(button, false);
    }
  });

  renderStep();
});
