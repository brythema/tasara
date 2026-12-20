import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SELLER_TIERS } from '../src/shared/tiers.mjs';
import { ROLES, SELLER_STATUSES } from '../src/shared/constants.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/* One Firebase project ID: the web config and the CLI default must name the same project. */
const webConfig = JSON.parse(await fs.readFile(path.join(root, '../assets/js/firebase/firebase-config.json'), 'utf8'));
const firebaserc = JSON.parse(await fs.readFile(path.join(root, '.firebaserc'), 'utf8'));
if (webConfig.projectId !== firebaserc.projects.default || webConfig.authDomain !== `${webConfig.projectId}.firebaseapp.com`) {
  throw new Error(`Firebase project ID mismatch: web config says "${webConfig.projectId}" (${webConfig.authDomain}), .firebaserc says "${firebaserc.projects.default}".`);
}
const placeholders = Object.entries(webConfig).filter(([, value]) => String(value).includes('YOUR_FIREBASE_')).map(([key]) => key);

const requiredFiles = [
  'firebase.json',
  'firestore.rules',
  'firestore.indexes.json',
  'src/server/firebase-admin.mjs',
  'src/server/admin-operations.mjs',
  'src/server/economy/transfer-service.mjs',
  'src/server/economy/reversal-service.mjs',
  'src/server/economy/account-status-service.mjs',
  'src/server/legal-acceptance-service.mjs'
];

for (const rel of requiredFiles) {
  try {
    await fs.access(path.join(root, rel));
  } catch {
    throw new Error(`Missing required backend file: ${rel}`);
  }
}

if (Object.keys(SELLER_TIERS).length !== 4) throw new Error('Expected exactly four seller tiers.');
if (SELLER_TIERS[1].stakeDisplay !== '$50') throw new Error('Tier 1 mismatch.');
if (SELLER_TIERS[2].stakeDisplay !== '$200') throw new Error('Tier 2 mismatch.');
if (SELLER_TIERS[3].stakeDisplay !== '$500') throw new Error('Tier 3 mismatch.');
if (SELLER_TIERS[4].stakeDisplay !== '$1,000+') throw new Error('Tier 4 mismatch.');
// Tiers are profile metadata only: they must never promise an automatic unit
// issuance (Omni is allocated by administrators, not automatically by tier).
for (const tier of Object.values(SELLER_TIERS)) {
  if ('omniIssued' in tier || 'omniDisplay' in tier) throw new Error(`Tier ${tier.id} still carries an issuance promise.`);
}

const buyerProfile = { name: 'Buyer', email: 'buyer@example.com', phone: '', address: '', role: ROLES.BUYER };
if ('tier' in buyerProfile) throw new Error('Buyer baseline unexpectedly includes tier.');

if (!Object.values(SELLER_STATUSES).every(status => ['pending', 'approved', 'rejected'].includes(status))) {
  throw new Error('Seller status configuration is incomplete.');
}

const firestoreRules = await fs.readFile(path.join(root, 'firestore.rules'), 'utf8');
if (!firestoreRules.includes("rules_version = '2';")) throw new Error('Firestore rules must use rules v2.');
if (/NGN|₦/i.test(firestoreRules)) throw new Error('Backend rules contain unexpected Naira references.');
if (!firestoreRules.includes('match /users/{uid}') || !firestoreRules.includes('allow create: if false;')) {
  throw new Error('Browser-side account creation must remain disabled; registration is server-authoritative.');
}
const registrationService = await fs.readFile(path.join(root, 'src/server/registration-service.mjs'), 'utf8');
const registrationRoute = await fs.readFile(path.join(root, '../api/v1/register-account.js'), 'utf8');
if (!registrationService.includes('termsAccepted') || !registrationService.includes('omniUseAcknowledged') || !registrationService.includes('isAdultOnDate') || !registrationService.includes('legalAcceptanceLogs')) {
  throw new Error('Server registration must enforce age and legal acknowledgement.');
}
if (!registrationRoute.includes('createMemberRegistration')) throw new Error('Registration API route is missing the trusted registration service.');
const acceptanceService = await fs.readFile(path.join(root, 'src/server/legal-acceptance-service.mjs'), 'utf8');
const acceptanceRoute = await fs.readFile(path.join(root, '../api/v1/accept-terms.js'), 'utf8');
if (!acceptanceService.includes('legalAcceptanceLogs') || !acceptanceService.includes('CURRENT_OMNI_POLICY_VERSION') || !acceptanceRoute.includes('recordLegalAcceptance')) {
  throw new Error('Existing members must be able to record versioned legal acceptance through the trusted API.');
}
if (!acceptanceService.includes('missingContactDetails') || !acceptanceRoute.includes("'dateOfBirth', 'name', 'phone', 'address'")) {
  throw new Error('A member whose registration never saved contact details must supply them before acceptance is recorded.');
}
if (!firestoreRules.includes('match /legalAcceptanceLogs/{eventId}')) {
  throw new Error('Legal acceptance logs must remain server-only.');
}
const sellerRules = firestoreRules.slice(firestoreRules.indexOf('match /sellers/{uid}'), firestoreRules.indexOf('match /accountNumbers/'));
if (/allow update:[^;]*isSelf\(/s.test(sellerRules)) {
  throw new Error('Sellers must not write their own record: edits go through /api/v1/seller-details so they return to review.');
}
if (!/match \/governmentIds\/\{versionId\}[^}]*allow read: if isAdmin\(\);[^}]*allow write: if false;/s.test(sellerRules)) {
  throw new Error('Government-ID versions must be readable by administrators only and written by the server only.');
}
const authFrontend = await fs.readFile(path.join(root, '../assets/js/firebase/auth.js'), 'utf8');
const loginFrontend = await fs.readFile(path.join(root, '../assets/js/pages/login.js'), 'utf8');
const acceptancePage = await fs.readFile(path.join(root, '../accept-terms.html'), 'utf8');
if (/TotpMultiFactorGenerator|multiFactor\(|getMultiFactorResolver|completeMfaSignIn|beginAdminTotpEnrollment|finishAdminTotpEnrollment/.test(authFrontend)) {
  throw new Error('The browser authentication module must not depend on TOTP or Firebase Identity Platform MFA.');
}
if (/loginMfaPanel|loginMfaForm|completeMfaSignIn|pendingMfaResolver/.test(loginFrontend) || /loginMfaPanel|authenticator app/i.test(await fs.readFile(path.join(root, '../login.html'), 'utf8'))) {
  throw new Error('The login page must use the email-and-password flow without an MFA challenge screen.');
}
const sharedStyles = await fs.readFile(path.join(root, '../assets/css/styles.css'), 'utf8');
const adminPage = await fs.readFile(path.join(root, '../dashboard-admin.html'), 'utf8');
if (!sharedStyles.includes('overflow-x: clip') || !sharedStyles.includes('overscroll-behavior-x: none') || !sharedStyles.includes('.table-scroll')) {
  throw new Error('The shared stylesheet must guard document overflow and provide a contained table scroller.');
}
if (!sharedStyles.includes('.role-toggle') || !sharedStyles.includes('width: 100%') || !adminPage.includes('overscroll-behavior-x: contain')) {
  throw new Error('Signup role controls and admin register tabs must stay within the viewport.');
}
if (!authFrontend.includes('hasCurrentLegalAcceptance') || !loginFrontend.includes('accept-terms.html') || !acceptancePage.includes('acceptOmniCheck')) {
  throw new Error('Existing members must be gated until current legal and Omni acceptance is recorded.');
}
const serverAuth = await fs.readFile(path.join(root, '../api/_lib/auth.js'), 'utf8');
if (!serverAuth.includes('requireCurrentLegalAcceptance') || !serverAuth.includes('LEGAL_ACCEPTANCE_REQUIRED')) {
  throw new Error('Server-side routes must enforce current legal acceptance, not only rely on browser redirects.');
}
/* The legal versions exist in three copies (server module, Firestore rules,
   browser gate). Compare all of them against the single server source so a
   half-applied policy bump fails the check instead of locking members out. */
const legalVersions = await import(new URL('../src/server/legal-versions.mjs', import.meta.url));
const browserAuth = await fs.readFile(path.join(root, '../assets/js/firebase/auth.js'), 'utf8');
for (const [constant, field] of [
  ['CURRENT_TERMS_VERSION', 'termsVersion'],
  ['CURRENT_PRIVACY_VERSION', 'privacyPolicyVersion'],
  ['CURRENT_OMNI_POLICY_VERSION', 'omniUsePolicyVersion']
]) {
  const version = legalVersions[constant];
  if (!firestoreRules.includes(`profile.${field} == '${version}'`)) {
    throw new Error(`firestore.rules ${field} does not match legal-versions.mjs (${version}).`);
  }
  if (!browserAuth.includes(`export const ${constant} = '${version}';`)) {
    throw new Error(`assets/js/firebase/auth.js ${constant} does not match legal-versions.mjs (${version}).`);
  }
  if ((field === 'termsVersion' || field === 'privacyPolicyVersion') && !acceptancePage.includes(version)) {
    throw new Error(`accept-terms.html visible legal version does not match ${constant} (${version}).`);
  }
}
if (!firestoreRules.includes('function hasCurrentLegalAcceptance(uid)')
  || !firestoreRules.includes('(isSelf(uid) && hasCurrentLegalAcceptance(uid)) || isAdmin()')) {
  throw new Error('Firestore must gate member operational data and administrator access on current legal acceptance.');
}
if (!firestoreRules.includes('match /emailOutbox/{jobId}') || !firestoreRules.includes('allow read, write: if false;')) {
  throw new Error('The transactional-email outbox must be server-only.');
}
if (!firestoreRules.includes("'name', 'email', 'phone', 'address', 'businessName', 'businessLocation', 'tier', 'updatedAt'")) {
  throw new Error('Seller status decisions must not be writable directly by administrator browsers.');
}

/* Security invariants that must never regress (B1/B2/B3/H1 fixes). */
if (/allow delete:\s*if\s+(?!false\b)/.test(firestoreRules)) {
  throw new Error('Member records are retained: no rule may allow a client to delete a document.');
}
if (!firestoreRules.includes("'blocked'")) {
  throw new Error('Blocked accounts must be stopped from editing their own records in the rules.');
}
if (!firestoreRules.includes("get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'admin'")) {
  throw new Error('isAdmin() must require BOTH the admin claim and the live users role record.');
}
if (!firestoreRules.includes('match /accountNumbers/{number}') || !firestoreRules.includes('match /counters/{counterId}')) {
  throw new Error('Immutable account-number ownership registry is missing.');
}
if (firestoreRules.includes('public.blob.vercel-storage.com')) {
  throw new Error('Public Blob URLs must never be accepted for government IDs.');
}


const apiRateLimit = await fs.readFile(path.join(root, '../api/_lib/rate-limit.js'), 'utf8');
if (!apiRateLimit.includes("collection('apiRateLimits')")) throw new Error('Distributed API rate limiting is missing.');

const apiRoot = path.join(root, '../api');
async function listDeployableApiRoutes(dir, prefix = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    // Vercel ignores underscore- and dot-prefixed files/directories under api/.
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await listDeployableApiRoutes(absolute, relative));
    else if (/\.(?:[cm]?js|ts)$/.test(entry.name)) found.push(relative);
  }
  return found;
}
const deployableApiRoutes = await listDeployableApiRoutes(apiRoot);
if (deployableApiRoutes.length !== 10) {
  throw new Error(`Expected 10 deployable Vercel API functions after admin consolidation; found ${deployableApiRoutes.length}: ${deployableApiRoutes.join(', ')}`);
}

const adminDispatcher = await fs.readFile(path.join(apiRoot, 'v1/admin/[action].js'), 'utf8');
if (/req\??\.query\??\.action|query\s*\[\s*['"]action['"]\s*\]/.test(adminDispatcher)) {
  throw new Error('The admin dispatcher must never select handlers from an action query parameter.');
}
const adminActions = [
  'allocations', 'audit', 'block-account', 'increase-supply', 'reverse', 'seller-decision',
  'supply', 'transactions', 'wallet-lookup', 'wallet-status'
];
for (const action of adminActions) {
  if (!adminDispatcher.includes(`'${action}'`)) throw new Error(`The consolidated admin dispatcher is missing action ${action}.`);
}
const vercelConfig = JSON.parse(await fs.readFile(path.join(root, '../vercel.json'), 'utf8'));
const cspHeader = (vercelConfig.headers || [])
  .flatMap(group => group.headers || [])
  .find(header => header.key.toLowerCase() === 'content-security-policy');
if (!cspHeader || !/\bframe-src\s+[^;]*\bblob:/i.test(cspHeader.value)) {
  throw new Error('CSP must allow Blob URLs in frame-src for the authenticated PDF preview.');
}
if (!/\bframe-ancestors\s+'self'/i.test(cspHeader.value)) {
  throw new Error('CSP frame-ancestors must permit same-origin Blob PDF preview frames.');
}
const xFrameOptions = (vercelConfig.headers || [])
  .flatMap(group => group.headers || [])
  .find(header => header.key.toLowerCase() === 'x-frame-options');
if (xFrameOptions?.value?.toUpperCase() !== 'SAMEORIGIN') {
  throw new Error('X-Frame-Options must permit same-origin Blob PDF preview frames only.');
}
for (const action of adminActions) {
  const sourceName = `admin-${action}`;
  const rewrite = (vercelConfig.rewrites || []).find(item => item.source === `/api/v1/${sourceName}`
    && item.destination === `/api/v1/admin/${action}`);
  if (!rewrite) throw new Error(`The legacy admin URL /api/v1/${sourceName} must rewrite to the dispatcher action ${action}.`);
}
for (const routeName of [
  'admin-allocations.js', 'admin-audit.js', 'admin-block-account.js', 'admin-increase-supply.js',
  'admin-reverse.js', 'admin-seller-decision.js', 'admin-supply.js',
  'admin-transactions.js', 'admin-wallet-lookup.js', 'admin-wallet-status.js'
]) {
  const source = await fs.readFile(path.join(apiRoot, '_handlers', routeName), 'utf8');
  if (source.includes('requireMfa') || !(source.includes('requireAdmin(') || source.includes('requireAdminIdentity'))) {
    throw new Error(`${routeName} must use the plain administrator check (admin role, no second-factor or 10-minute sign-in gate).`);
  }
}

const firestoreIndexes = JSON.parse(await fs.readFile(path.join(root, 'firestore.indexes.json'), 'utf8'));
const rateLimitTtl = (firestoreIndexes.fieldOverrides || []).find(field =>
  field.collectionGroup === 'apiRateLimits' && field.fieldPath === 'expiresAt'
);
if (!rateLimitTtl?.ttl) throw new Error('Firestore TTL for apiRateLimits.expiresAt must be deployed from firestore.indexes.json.');
const authSource = await fs.readFile(path.join(root, '../api/_lib/auth.js'), 'utf8');
if (authSource.includes('ADMIN_MFA_REQUIRED') || /ageSeconds|authTime/.test(authSource)) {
  throw new Error('The administrator check must stay simple: no recent-sign-in or second-factor gate.');
}
const auditService = await fs.readFile(path.join(root, 'src/server/economy/audit-service.mjs'), 'utf8');
if (!auditService.includes("collection('auditLogs')") || !auditService.includes('startAfter') || !auditService.includes('MAX_LIMIT')) {
  throw new Error('The admin audit service must use a bounded, cursor-paginated server-side query.');
}
const adminWalletJs = await fs.readFile(path.join(root, '../assets/js/pages/treasury.js'), 'utf8');
for (const needed of ['getAdminSupply', 'getAdminWalletLookup', 'adminAllocate', 'adminSetWalletStatus', 'adminReverse', 'adminIncreaseSupply', 'createIdempotencyKey']) {
  if (!adminWalletJs.includes(needed)) throw new Error(`The treasury must use ${needed} through the server API.`);
}
if (/postTransfer|setDoc|addDoc|updateDoc/.test(adminWalletJs)) {
  throw new Error('The treasury must never send Omni or write financial documents from the browser.');
}
const emailSource = await fs.readFile(path.join(root, '../api/_lib/email.js'), 'utf8');
if (!emailSource.includes('RESEND_API_KEY') || !emailSource.includes('Idempotency-Key')) {
  throw new Error('Transactional email delivery must be configured and idempotent.');
}
const terms = await fs.readFile(path.join(root, '../assets/docs/terms-of-service.md'), 'utf8');
const privacy = await fs.readFile(path.join(root, '../assets/docs/privacy-policy.md'), 'utf8');
if (!terms.includes('Omni is not a financial instrument') || !terms.includes('only within the TASARA network')) {
  throw new Error('Terms must define Omni as a network-only, non-financial-instrument coin.');
}
if (!privacy.includes('date of birth') || !privacy.includes('transactional emails')) {
  throw new Error('Privacy Policy must disclose registration and service-email processing.');
}

/* Wallet rules: one permanent transaction record per movement, balances only moved by the server. */
const walletTransferSource = await fs.readFile(path.join(root, 'src/server/economy/transfer-service.mjs'), 'utf8');
if (!walletTransferSource.includes('assertOmniAmount(amountOmni)') || !walletTransferSource.includes('db.runTransaction')) {
  throw new Error('Transfers must validate the amount and move balances inside one Firestore transaction.');
}
for (const collectionName of ['wallets', 'transactions']) {
  const start = firestoreRules.indexOf(`match /${collectionName}/`);
  const block = start < 0 ? '' : firestoreRules.slice(start, firestoreRules.indexOf('\n    }', start));
  if (!block.includes('allow read, write: if false;')) {
    throw new Error(`${collectionName} must never be readable or writable from the browser.`);
  }
}

const apiAuth = await fs.readFile(path.join(root, '../api/_lib/auth.js'), 'utf8');
if (apiAuth.includes("searchParams.get('token')")) {
  throw new Error('api/_lib/auth.js must never accept ID tokens from the query string.');
}
const sellerDocs = await fs.readFile(path.join(root, '../assets/js/firebase/seller-documents.js'), 'utf8');
if (sellerDocs.includes('token=${encodeURIComponent') || /['"`]token=/.test(sellerDocs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))) {
  throw new Error('seller-documents.js must never put an ID token in a URL.');
}
if (!sellerDocs.includes('TARGET_IMAGE_BYTES = 500 * 1024') || !sellerDocs.includes('prepareGovernmentIdFile') || !sellerDocs.includes('uploadFile, token')) {
  throw new Error('Government-ID images must be optimised on-device before upload when browser support allows it.');
}
const reconciliationSource = await fs.readFile(path.join(root, 'src/server/economy/reconciliation-service.mjs'), 'utf8');
const reconciliationScript = await fs.readFile(path.join(root, 'scripts/reconcile-economy.mjs'), 'utf8');
if (!reconciliationSource.includes('FieldPath.documentId()') || !reconciliationSource.includes('startAfter(cursor)') || !reconciliationSource.includes('RECONCILIATION_DEFAULT_MAX_DOCUMENTS') || !reconciliationScript.includes('--full')) {
  throw new Error('Economy reconciliation must page through documents, default to bounded reads, and offer an explicit full scan.');
}


/* Identity-format invariants. */
const amountValidation = await fs.readFile(path.join(root, 'src/server/economy/validation.mjs'), 'utf8');
const accountCodeSource = await fs.readFile(path.join(root, 'src/server/account-code.mjs'), 'utf8');
const registrationSource = await fs.readFile(path.join(root, 'src/server/registration-service.mjs'), 'utf8');
const accountBackfill = await fs.readFile(path.join(root, 'scripts/backfill-account-codes.mjs'), 'utf8');
for (const page of ['../wallet.html', '../treasury.html']) {
  const html = await fs.readFile(path.join(root, page), 'utf8');
  if (/max=\"10000\"/.test(html)) throw new Error(`${page} must not cap amounts at 10,000: the supply can grow.`);
}
if (!amountValidation.includes('export function assertOmniAmount') || !amountValidation.includes('d{1,3}') || !amountValidation.includes('BigInt')) {
  throw new Error('All posted Omni amounts must be parsed exactly and limited to three decimal places.');
}
if (!accountCodeSource.includes("import { randomInt } from 'node:crypto'") || !accountCodeSource.includes('ACCOUNT_CODE_LENGTH = 8') || !accountCodeSource.includes('/^[A-Z][A-Z0-9]{7}$/')) {
  throw new Error('Account codes must be eight characters, letter-leading and generated with cryptographic randomness.');
}
if (!registrationSource.includes('createAccountCode') || !registrationSource.includes("collection('accountNumbers')") || !registrationSource.includes('newWalletDoc')) {
  throw new Error('Registration must reserve a random account code and create the empty wallet.');
}
if (!accountBackfill.includes('explicit --project-id') || !accountBackfill.includes('transaction.create(registryRef') || !accountBackfill.includes('walletRef')) {
  throw new Error('Account-code backfill must be project-scoped, collision-safe and keep wallet account codes in step.');
}
const walletCore = await fs.readFile(path.join(root, '../assets/js/economy/wallet-core.js'), 'utf8');
const walletPage = await fs.readFile(path.join(root, '../assets/js/pages/wallet.js'), 'utf8');
const adminWalletPage = await fs.readFile(path.join(root, '../assets/js/pages/treasury.js'), 'utf8');
if (!walletCore.includes('subunits / 1000') || !walletCore.includes('maximumFractionDigits: 3') || !walletCore.includes('canonicalOmniInput')) {
  throw new Error('The frontend wallet must format and submit fractional Omni using integer subunits.');
}
if (!walletPage.includes('amountOmni') || !adminWalletPage.includes('amountOmni')) {
  throw new Error('Member transfers and admin allocations must submit canonical Omni decimal strings.');
}
const assistantCss = await fs.readFile(path.join(root, '../assets/css/ask-tasara.css'), 'utf8');
const assistantJs = await fs.readFile(path.join(root, '../assets/js/ask-tasara.js'), 'utf8');
if (!assistantCss.includes('--ask-visual-viewport-height') || !assistantCss.includes('pointer-events: auto') || !assistantJs.includes('visualViewport.offsetTop') || !assistantJs.includes('focusable')) {
  throw new Error('The mobile assistant must track the visual viewport and keep keyboard focus within its dialog.');
}
if (!accountBackfill.includes('walletRef')) throw new Error('Account-code backfill must update wallet account-code metadata when a wallet exists.');

/* Every element id a page script looks up must exist in its page, so a renamed control cannot silently break a screen. */
for (const [page, script] of [
  ['wallet.html', 'assets/js/pages/wallet.js'],
  ['treasury.html', 'assets/js/pages/treasury.js'],
  ['dashboard-admin.html', 'assets/js/pages/dashboard-admin.js'],
  ['dashboard-seller.html', 'assets/js/pages/dashboard-seller.js'],
  ['accept-terms.html', 'assets/js/pages/accept-terms.js'],
  ['verify-email.html', 'assets/js/pages/verify-email.js']
]) {
  const html = await fs.readFile(path.join(root, '..', page), 'utf8');
  const source = await fs.readFile(path.join(root, '..', script), 'utf8');
  const used = [...source.matchAll(/(?:\$|getElementById)\('([A-Za-z0-9_-]+)'\)/g)].map(match => match[1]);
  const missing = [...new Set(used)].filter(id => !html.includes(`id="${id}"`) && !source.includes(`id="${id}"`));
  if (missing.length) throw new Error(`${script} looks up ids that ${page} does not define: ${missing.join(', ')}`);
}


console.log('TASARA backend static checks passed.');
console.log(`Firebase project: ${webConfig.projectId}`);
if (placeholders.length) console.log(`NOTICE: paste these web-app values from the Firebase console before going live: ${placeholders.join(', ')}.`);
console.log('Roles:', Object.values(ROLES).join(', '));
console.log('Seller statuses:', Object.values(SELLER_STATUSES).join(', '));
console.log('Seller tiers:', Object.values(SELLER_TIERS).map(t => `${t.id}:${t.stakeDisplay}`).join(' | '));
