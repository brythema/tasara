import { getFirebaseServices } from '../firebase/firebase-client.js';
import { getCurrentProfile, hasCurrentLegalAcceptance, observeAuth } from '../firebase/auth.js';
import { ROLES, SELLER_STATUSES } from '../firebase/constants.js';
import { observeSeller } from '../firebase/profiles.js';
import { getSellerTier } from '../firebase/tiers.js';
import { SELLER_TELEGRAM_URL } from '../firebase/firebase-config.js';
import { uploadSellerGovernmentId } from '../firebase/seller-documents.js';
import { updateSellerDetails } from '../economy/economy-api.js';

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ?? '—';
}
/* A corrupt/unknown tier on one document must never break the whole
   dashboard (mirrors the guard the admin register uses). */
function tierOf(tier) {
  try {
    return getSellerTier(tier);
  } catch (_) {
    return null;
  }
}
function showError(message) {
  const box = document.getElementById('sellerDashboardError');
  if (box) { box.textContent = message; box.classList.add('show'); }
}
function clearError() { document.getElementById('sellerDashboardError')?.classList.remove('show'); }

function renderStatus(app) {
  const pill = document.getElementById('statusPill');
  const copy = document.getElementById('statusCopy');
  const approvedArea = document.getElementById('approvedArea');
  const uploadArea = document.getElementById('sellerUploadArea');
  const note = document.getElementById('reviewNote');
  const joinBtn = document.getElementById('joinSellerBtn');
  const joinNote = document.getElementById('joinSellerNote');
  if (!pill || !copy) return;

  const approved = app.status === SELLER_STATUSES.APPROVED;
  if (joinBtn) joinBtn.disabled = !approved;
  if (joinNote) joinNote.style.display = approved ? 'none' : 'block';
  /* The wallet stays locked until an Administrator approves the account. */
  const walletLaunch = document.getElementById('walletLaunch');
  if (walletLaunch) {
    walletLaunch.classList.toggle('is-locked', !approved);
    walletLaunch.setAttribute('aria-disabled', String(!approved));
    walletLaunch.tabIndex = approved ? 0 : -1;
    const label = document.getElementById('walletLaunchLabel');
    if (label) label.textContent = approved ? 'Open wallet' : 'Locked until approved';
  }

  pill.className = 'status-pill';
  if (app.status === SELLER_STATUSES.APPROVED) {
    pill.classList.add('status-live');
    pill.innerHTML = '<span class="status-dot"></span> Approved — your Merchant Steward access is active';
    copy.textContent = 'Your application has been approved by a TASARA Administrator. Your Merchant Steward status is now active.';
    approvedArea?.classList.add('show');
  } else if (app.status === SELLER_STATUSES.REJECTED) {
    pill.classList.add('status-rejected');
    pill.innerHTML = '<span class="status-dot"></span> Application not approved';
    copy.textContent = 'An Administrator reviewed the application and it was not approved.';
    approvedArea?.classList.remove('show');
  } else {
    pill.classList.add('status-pending');
    pill.innerHTML = '<span class="status-dot"></span> Awaiting Administrator approval';
    copy.textContent = 'Your application is pending review. Full Merchant Steward access remains locked until an Administrator approves it.';
    approvedArea?.classList.remove('show');
  }
  uploadArea?.classList.add('show');

  if (note) {
    note.textContent = app.reviewNote ? `Administrator note: ${app.reviewNote}` : '';
    note.style.display = app.reviewNote ? 'block' : 'none';
  }
}

// Module scripts evaluate after the document is parsed, but a dependency's
// top-level await can let DOMContentLoaded fire first — so never rely on it.
const onReady = fn => (document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', fn)
  : fn());

onReady(async () => {
  try {
    const services = getFirebaseServices();

    /* Edit-details form state + element refs. Declared before the auth
       observer so its callbacks (and the live seller observer nested in it)
       can touch them without depending on async ordering. The personal fields
       are prefilled from the users doc at boot; the business fields are
       prefilled once from the live seller snapshot so a live re-render never
       clobbers a half-typed edit. */
    let businessFieldsPrefilled = false;
    const editName = document.getElementById('editName');
    const editPhone = document.getElementById('editPhone');
    const editAddress = document.getElementById('editAddress');
    const editBizName = document.getElementById('editBizName');
    const editBizLoc = document.getElementById('editBizLoc');
    const editBtn = document.getElementById('editDetailsBtn');
    const editNote = document.getElementById('editDetailsNote');
    const editCard = document.getElementById('editDetailsCard');
    const editToggle = document.getElementById('editDetailsToggle');
    const dashboardIdUpload = document.getElementById('dashboardIdUpload');
    const dashboardUploadBtn = document.getElementById('dashboardUploadBtn');
    const dashboardUploadFilename = document.getElementById('dashboardUploadFilename');
    const sellerUploadStatus = document.getElementById('sellerUploadStatus');
    const prefillBusiness = app => {
      if (businessFieldsPrefilled || !app) return;
      businessFieldsPrefilled = true;
      if (editBizName) editBizName.value = app.businessName || '';
      if (editBizLoc) editBizLoc.value = app.businessLocation || '';
    };

    /* The editor is collapsed behind the toggle button, so it never clutters
       the dashboard until the seller asks for it. */
    editToggle?.addEventListener('click', () => {
      const opening = editCard.hidden;
      editCard.hidden = !opening;
      editToggle.textContent = opening ? 'Close editor' : 'Edit details';
      if (opening) editName?.focus();
      else editToggle.focus();
    });

    editBtn?.addEventListener('click', async () => {
      const note = message => { if (editNote) editNote.textContent = message; };
      editBtn.disabled = true;
      editBtn.textContent = 'Saving…';
      try {
        await updateSellerDetails({
          name: editName.value,
          phone: editPhone.value,
          address: editAddress.value,
          businessName: editBizName.value,
          businessLocation: editBizLoc.value
        });
        setText('rowName', editName.value.trim());
        setText('rowPhone', editPhone.value.trim());
        setText('rowAddress', editAddress.value.trim());
        note('Details saved. Your account is pending until an Administrator approves the change.');
      } catch (error) {
        note(error.message || 'Could not save your details.');
      } finally {
        editBtn.disabled = false;
        editBtn.textContent = 'Save details';
      }
    });

    dashboardIdUpload?.addEventListener('change', () => {
      if (dashboardUploadFilename) dashboardUploadFilename.textContent = dashboardIdUpload.files?.[0]?.name || '';
      if (sellerUploadStatus) { sellerUploadStatus.hidden = true; sellerUploadStatus.textContent = ''; }
    });

    dashboardUploadBtn?.addEventListener('click', async () => {
      const user = services.auth.currentUser;
      const file = dashboardIdUpload?.files?.[0];
      if (!user) return showError('Your session has ended. Sign in again.');
      if (!file) return showError('Choose a government-issued ID file before uploading.');
      dashboardUploadBtn.disabled = true;
      dashboardUploadBtn.textContent = 'Uploading securely…';
      clearError();
      if (sellerUploadStatus) { sellerUploadStatus.hidden = true; sellerUploadStatus.textContent = ''; }
      try {
        const result = await uploadSellerGovernmentId({ ...services, uid: user.uid, file });
        if (sellerUploadStatus) {
          const deliveryMessage = result.emailStatus === 'sent'
            ? 'A confirmation email has been sent.'
            : 'The confirmation email is queued for delivery; your dashboard status is authoritative.';
          sellerUploadStatus.textContent = `${result.optimized ? 'Your ID image was optimised on your device before upload. ' : ''}Your verification document was received. ${deliveryMessage}`;
          sellerUploadStatus.hidden = false;
        }
        if (dashboardIdUpload) dashboardIdUpload.value = '';
        if (dashboardUploadFilename) dashboardUploadFilename.textContent = '';
      } catch (error) {
        showError(error.message || 'The verification document could not be uploaded. Please try again.');
      } finally {
        dashboardUploadBtn.disabled = false;
        dashboardUploadBtn.textContent = 'Upload document';
      }
    });

    document.getElementById('joinSellerBtn')?.addEventListener('click', () => {
      const btn = document.getElementById('joinSellerBtn');
      if (btn.disabled) return;
      btn.classList.add('tilted');
      /* Open synchronously inside the click: a delayed window.open is treated
         as a weaker user gesture and can be popup-blocked. Only approved
         sellers may reach the community; renderStatus() keeps the button
         disabled until the live status snapshot says approved. */
      window.open(SELLER_TELEGRAM_URL, '_blank', 'noopener');
    });

    observeAuth(services, async user => {
      if (!user) return window.location.replace('login.html');
      const profile = await getCurrentProfile(services);
      if (!profile) return window.location.replace('login.html');
      if (!hasCurrentLegalAcceptance(profile)) return window.location.replace('accept-terms.html');
      if (profile.role !== ROLES.SELLER) {
        return window.location.replace(profile.role === ROLES.BUYER ? 'dashboard-buyer.html' : 'dashboard-admin.html');
      }

      setText('userName', (profile.name || 'there').split(' ')[0]);
      setText('rowName', profile.name);
      setText('rowEmail', profile.email);
      setText('rowPhone', profile.phone);
      setText('rowAddress', profile.address);
      if (editName) editName.value = profile.name || '';
      if (editPhone) editPhone.value = profile.phone || '';
      if (editAddress) editAddress.value = profile.address || '';

      const unsubscribe = observeSeller({ ...services, uid: user.uid }, app => {
        if (!app) return showError('Your seller application record could not be found.');
        const tier = tierOf(app.tier);
        setText('rowBizName', app.businessName);
        setText('rowBizLoc', app.businessLocation);
        setText('rowTier', tier ? `Tier ${tier.id} — ${tier.name}` : (app.tier ? `Tier ${app.tier}` : 'Tier —'));
        setText('rowFile', app.governmentIdPath ? `${app.governmentIdName || 'Uploaded'} ✓` : 'Not yet uploaded');
        setText('tierNameTag', app.status === SELLER_STATUSES.APPROVED
          ? (tier ? tier.name : 'Approved')
          : `${tier ? tier.name : 'Application'} · ${app.status}`);
        renderStatus(app);
        prefillBusiness(app);
      }, showError);
      window.addEventListener('pagehide', unsubscribe, { once: true });

    });
  } catch (error) {
    console.error(error);
    showError(error.message || 'Firebase is not connected yet.');
  }
});
