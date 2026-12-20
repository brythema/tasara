# TASARA Firebase Setup

## 1. Create the Firebase project

In Firebase Console:

- Use the one TASARA project: `tasara-hemabryt`. It is the only project ID in this repository (`backend/.firebaserc` and the web config), and `npm run check` fails if they disagree.
- Register the TASARA web app and copy its Firebase web configuration.
- Enable Authentication → Sign-in method → Email/Password.
- Keep at least two administrator accounts so you are never locked out.
- Create a Cloud Firestore database.

(Firebase Storage is not used or configured. Government IDs are stored in a private Vercel Blob store.)

## 2. Connect the website

Edit:

`assets/js/firebase/firebase-config.json`

This JSON file is fetched at runtime by `assets/js/firebase/firebase-config.js`. `projectId` and `authDomain` are already set for `tasara-hemabryt`. Replace the three `YOUR_FIREBASE_*` placeholders (`apiKey`, `messagingSenderId`, `appId`) with the values from Project settings → Your apps → SDK setup and configuration; the site shows its "not configured" state until you do. The web API key is public-by-design identifier data; access control is enforced by Firestore security rules, server-side Admin SDK gates and the project's authorized domains. No Firebase Storage client is used.

The static website uses Firebase's modular browser SDK through Firebase's official CDN. Firebase documents this browser-module pattern for no-build-tool sites; for a production build system, npm + bundling is the longer-term optimization path.

## 3. Deploy Firebase rules and indexes

From the `backend/` directory:

```bash
npm install
firebase login
firebase use default
firebase deploy --only firestore:rules,firestore:indexes
```

Firebase Storage is not part of this application. Government-ID documents use the private Blob flow described below.

## 4. Configure the server environment (Vercel)

Set these server-only environment variables on Vercel (Production + Preview):

- `FIREBASE_SERVICE_ACCOUNT_JSON` — the full service-account JSON (one variable). Never shipped to the browser or Git.
- `FIREBASE_PROJECT_ID` — expected project ID, so a misconfigured environment fails loudly.
- `RESEND_API_KEY` and `RESEND_FROM_EMAIL` — Resend API key and a sender address on a domain verified in Resend. Used for Merchant Steward application-received and approve/reject notifications.
- `APP_BASE_URL` — canonical TASARA site origin used in notification links.
- `CRON_SECRET` — long random secret used to authorize the scheduled maintenance endpoint. Vercel sends it as a Bearer token when configured.
- `BLOB_READ_WRITE_TOKEN` — Vercel Blob private-store token (created when you add the Blob store).
- `BLOB_STORE_HOST` — exact hostname for that private store, e.g. `store-id.private.blob.vercel-storage.com` (no `https://`, path or trailing slash).
- Government-ID documents are accepted only from the configured private Vercel Blob host. The backend rejects public URLs and other private stores.

The complete placeholder list is in `backend/.env.example`. Locally, copy it to `backend/.env.local`; never commit actual secrets.

Security headers (CSP, HSTS, `frame-ancestors 'self'`, `Referrer-Policy`, `nosniff`) are applied to every route by `vercel.json` at the repo root — no extra configuration needed.

## 5. Provision the first administrator

Create/download a Firebase Admin SDK service-account credential and set `GOOGLE_APPLICATION_CREDENTIALS` locally. Never commit that JSON file.

```bash
# Password comes from ADMIN_PASSWORD or a hidden prompt — never from the command line.
npm run provision:admin -- admin@example.com "TASARA Administrator"
# Re-running for an existing administrator keeps their password unless you add --reset-password.
```

The script creates the admin user (it refuses to convert an existing member account — use a separate email), merges the `admin` custom claim into any existing claims, revokes earlier sessions, and creates `users/{uid}` with `role: admin` **and an `accountNumber`** (admins hold real wallets so members can send them Omni).

Firebase documents custom claims as the mechanism for role-based access control, with claims set from a privileged server environment and enforced in Security Rules. Note both are required: the claim AND the `users/{uid}.role` record must agree for admin access (see README "Authorization model").

After provisioning, the administrator should sign out and back in so the refreshed token contains the claim. Administrators sign in with email and password like everyone else. The browser does not enrol or challenge for TOTP MFA. For an existing Firebase project, check whether administrators still have a second factor enrolled and resolve legacy enrolments through Firebase's supported administrative process before switching to this client; this application does not silently remove them.

## 5b. Create the Omni treasury (once)

From `backend/`, with the same service-account credentials:

```bash
npm run bootstrap:economy -- --confirm   # creates the treasury with the starting 10,000 Omni
npm run reconcile:economy                # bounded read-only check (up to 5,000 docs per collection)
npm run reconcile:economy -- --full      # complete paginated check; reads every wallet and transaction
```

To add more Omni later, use **Increase total supply** on the Treasury page (Allocate tab). No command line is needed.

## 6. Frontend behavior

The website has one sign-in form. After authentication, the `users/{uid}.role` value routes the account:

- `buyer` → `dashboard-buyer.html`
- `seller` → `dashboard-seller.html`
- `admin` → `dashboard-admin.html`

No admin toggle and no browser-side admin access code are used.

## 7. Realtime approval flow

The admin dashboard listens to seller records. The seller dashboard listens to its own seller record. Firestore `onSnapshot()` is used so a new seller appears to the admin and an admin decision reaches the seller without a manual refresh. Firebase documents `onSnapshot()` for realtime document/query updates.

## 8. Transactional email and scheduled recovery

The application uses Resend for transactional email. Verify your sender domain and create an API key in Resend, then configure `RESEND_API_KEY` and `RESEND_FROM_EMAIL` on Vercel (Production and Preview). Registration/decision routes attempt delivery immediately and retain failures in the server-only `emailOutbox` collection.

The root `vercel.json` schedules `/api/cron/process-maintenance` daily at 09:00 UTC (10:00 WAT). Configure the same `CRON_SECRET` in the Vercel project environment. The worker retries pending email delivery, private document deletion and Firebase Auth deletion. Immediate notifications do not wait for the daily job; the schedule is a recovery mechanism.

Vercel Cron invocation timing depends on the selected plan. On Hobby, a daily schedule may execute within the scheduled hour; Pro/Enterprise provide finer schedule precision. Check the current Vercel limits before relying on a tighter SLA.

## 9. Government-ID storage (Vercel Blob)

The only uploaded file in this phase is the seller government ID. It is stored in a PRIVATE Vercel Blob store through the same-origin function `api/tdoc-upload.js` (owner-only, 4 MB cap, extension-derived content type). The Firestore `sellers/{uid}.governmentIdPath` holds the blob URL.

- Reads go through `api/tdoc-read.js`: admin-only (admin claim + live role record), streamed server-side, `no-store` + `no-referrer` headers, never a token in a URL.
- Documents are never deleted. Every upload is kept as a version under `sellers/{uid}/governmentIds` (administrator read only); the seller record points at the newest file.
- `api/tdoc-upload.js` refuses unconfirmed emails and checks that the blob URL is on the private store host family and under the uploader's own `seller-government-id/{uid}/` path.

Official Firebase references used for the architecture:
- https://firebase.google.com/docs/web/setup
- https://firebase.google.com/docs/auth/admin/custom-claims
- https://firebase.google.com/docs/firestore/query-data/listen
- https://vercel.com/docs/storage/vercel-blob
