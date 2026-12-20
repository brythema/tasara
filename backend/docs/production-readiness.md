# TASARA production readiness and recovery runbook

## Runtime and deployment

- Use Node.js **24.12.0 or later** for local installs, CI and the Vercel project runtime. The locked Firebase client dependency graph includes packages that declare Node `>=24.12.0`.
- Install from both lockfiles: `npm ci` at the repository root and `npm ci` under `backend/`.
- Set the Vercel project environment variables documented in `backend/.env.example`, including `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_HOST`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APP_BASE_URL`, and `CRON_SECRET` (the exact private store hostname, without scheme or path).
- Government-ID documents must be stored in a **Private** Vercel Blob store. The browser and Firestore rules accept only the private Vercel hostname family; every server route additionally pins the exact host to `BLOB_STORE_HOST`. Public Blob URLs and other private stores are rejected.

## Account-code registry migration (mandatory before deploying the new Firestore rules)

The new rules require every existing account code to have an immutable `accountNumbers/{code}` owner record. Backfill the intended Firebase project before publishing the new rules:

1. Take a fresh Firestore backup/export.
2. Temporarily pause public signups so no registrations race the migration/deployment window.
3. Run `cd backend && npm run backfill:account-codes` for a read-only dry run, passing the intended project ID where needed.
4. Review the proposed assignments and check that each account maps to one current member profile. The script stops on unsupported roles, missing buyer/seller profiles and registry inconsistencies.
5. After confirming the target, run `npm run backfill:account-codes -- --apply --project-id=tasara-hemabryt`. The script refuses to apply without an explicit, matching project ID and assigns each code inside a Firestore transaction.
6. Verify `users`, `buyers`, `sellers`, any existing wallet metadata and immutable `accountNumbers/{code}` registry entries are consistent. Legacy numeric registry records are retained for audit; the old counters collection is closed to new writes.
7. Deploy the Firestore rules and new frontend together only after the migration is complete, then re-enable signups.

The `accountNumbers` registry is append-only. Do not delete or reassign a code. A closed account keeps its code and its record, which is what prevents identity reuse.

## Existing public KYC document migration (mandatory before production)

The stricter code accepts only private Vercel Blob URLs for new and existing KYC operations, but changing application code or Firestore rules does **not** make an already-public Blob object private or revoke its old URL. Treat any previously uploaded public government-ID document as exposed until it has been migrated and the old object is deleted.

1. Inventory every `sellers/{uid}.governmentIdPath` value and identify URLs whose hostname contains `.public.blob.vercel-storage.com`. Do not print full URLs or document contents into general logs or support tickets.
2. Pause seller document replacement and account approval while the migration is in progress. Use a trusted, one-off server-side migration tool with narrowly scoped credentials to retrieve each old object, validate its owner/path and file signature, then upload it to the configured **Private** Blob store under `seller-government-id/{uid}/...`. Never expose the private read token to the browser.
3. Update the seller record to the new private URL only after the private upload has been verified. Record an audit event for each migrated UID and retain no copy of the old public URL in ordinary logs. If safe migration cannot be guaranteed, request a fresh document upload through the authenticated seller flow instead.
4. Delete the old public Blob object and verify that its old URL no longer serves the document. A Firestore export or deletion of the database field does not revoke the public object.
5. Re-run the inventory until no active seller record references a public URL.

Do not deploy the strict rules and document routes while active seller records still depend on public Blob URLs: those documents will no longer be readable through the application, but may remain accessible to anyone holding the old public URL until the object itself is removed.

## Registration, age eligibility and legal acceptance

New buyer and Merchant Steward registrations are finalised by `POST /api/v1/register-account` using the Firebase Admin SDK. The server, not browser validation, requires a valid date of birth showing age 18 or older and three separate affirmative acknowledgements: current Terms of Service, current Privacy Policy and the Omni network-only restriction. The server records the accepted document versions and timestamps on `users/{uid}`. Browser writes to create `users`, `buyers` or `sellers` are denied by Firestore rules.

The current published Terms and Omni-use policy versions are `2026-12-10`; the unchanged Privacy Policy version is `2026-12-07`. If legal copy changes materially, update the version constants and public PDF/Markdown documents together. Existing accounts created before this control was introduced are not silently re-written as having accepted the new versions. They are routed to `accept-terms.html` and must complete the explicit re-acceptance flow before entering any buyer, seller or Administrator dashboard. The authenticated `/api/v1/accept-terms` route validates the date of birth, records the current versions and timestamp, and appends a server-only `legalAcceptanceLogs` event. The same acceptance requirement is also enforced inside server-side API authorization for all wallet, administrator and government-ID operations; redirecting the browser alone is not the security boundary. Existing recorded dates of birth cannot be changed through this flow.

Omni is described in public product copy and registration as not a financial instrument and as a TASARA-network-only coin. Do not deploy copy that suggests external-wallet transfers, cash redemption, public exchange, external payment use, or value outside TASARA. Obtain qualified legal review before relying on these statements as regulatory classification.

## Transactional email and scheduled recovery

Resend is the configured transactional email provider. Verify the sender domain and configure `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `APP_BASE_URL`. Application received and approve/reject messages are attempted immediately; failures stay in the `emailOutbox` collection. The scheduled `/api/cron/process-maintenance` route retries email, private document cleanup and Firebase Auth deletion work. Set `CRON_SECRET` on Vercel. The schedule is daily at 09:00 UTC (10:00 WAT), so this is a retry mechanism, not the primary delivery path. Resend's email endpoint supports idempotency keys for retry protection.

## Administrator access

Administrators sign in with email and password like every other member. The server accepts an admin request when the Firebase token carries the `admin` claim, the live `users/{uid}.role` record says `admin`, and the current legal terms are accepted. There is no authenticator step and no "signed in within ten minutes" rule. Firebase Authentication already protects sign-in; keep administrator passwords strong and keep at least two administrator accounts.

Before moving an existing project to this password-only client, check whether any administrator accounts still have an enrolled second factor. The browser no longer implements an MFA challenge, so resolve any legacy enrolment through the project's supported administrative process before those accounts next sign in. The application does not silently remove a user's existing Firebase MFA enrolment.

The Treasury page includes a read-only, newest-first, cursor-paginated audit trail backed by `GET /api/v1/admin-audit`. Firestore `auditLogs` is not readable by browsers.

## Rate limits

Registration, legal acceptance, seller edits and seller ID upload/read requests use Firestore-backed per-user rate limits. Wallet and admin routes are not rate limited. The `apiRateLimits` collection is server-only. Its `expiresAt` TTL policy is declared in `firestore.indexes.json` and is applied with `firebase deploy --only firestore`. TTL cleanup is asynchronous (typically within about 24 hours after expiry) and each deletion is billed as a normal Firestore delete. The TTL field is exempted from ordinary indexing because the application does not query it. Rate limiting is a safety control, not a substitute for edge/WAF abuse protection.

## Firestore backups and recovery

Backups are a project-level Google Cloud/Firebase operation and cannot be activated by committing application code. Before launch:

- Configure scheduled Firestore backups in the Google Cloud console or via the supported Firestore backup tooling for the project.
- Enable Point-in-Time Recovery (PITR) where available and appropriate for the selected database edition/region.
- Define retention, access control and an owner for backup monitoring.
- Perform a restoration drill into a non-production project and run `npm run reconcile:economy` before accepting the backup plan.
- Keep the Vercel Blob private-store recovery/retention plan separate from Firestore backups; a Firestore export does not contain the government-ID file bytes.

## Launch verification

From the repository root:

```bash
npm ci --no-audit --no-fund
node --check api/tdoc-upload.js
node --check api/tdoc-read.js
```

Then from `backend/`:

```bash
npm ci --no-audit --no-fund
npm run check
```

A deployment is not production-ready until the account registry migration has completed, backups have been restored successfully in a drill, and the Vercel/Firebase environment has been checked against the runbook.


## Wallet launch

The wallet is intentionally small. For a fresh Firebase project: deploy `firestore.rules` and `firestore.indexes.json`, then run `npm run bootstrap:economy -- --confirm` once from `backend/`. This creates the treasury and the starting 10,000 Omni. Members get their wallet automatically when they register. If you already had members before this version, they need wallets created (a one-off script is easy to add; none is included because no live data was assumed).

## Operating model

**Treasury and administrator accounts.** All administrator accounts share one treasury wallet. An administrator "sending" Omni posts an allocation from the treasury; anyone sending Omni to an administrator's account number credits the treasury. Everyone else can send to everyone else (buyer, seller or administrator); sellers must be approved first. A frozen wallet cannot send or receive.

**Two-step actions.** Allocation, reversal, freeze/unfreeze, block/unblock and increasing the supply each need a button press and then an explicit confirmation (with a written reason where audited).

**Blocking.** Blocking an account marks `users/{uid}` and the role record `accountStatus: "blocked"`, freezes the wallet, disables the Firebase sign-in and revokes its sessions. Nothing is deleted. Unblocking reverses all of it. Every API and security rule refuses a blocked account.

**Permanent record.** Every movement of Omni is one document in `transactions`, which nothing edits or deletes. A reversal is a new linked record, and the original is marked `reversedBy`.

**Seller changes return to review.** A seller never writes their own record. Any real change to name, phone, address, business name or business location goes through `POST /api/v1/seller-details`, and any ID upload goes through `api/tdoc-upload`; both put the account back to `pending` in the same transaction (with an audit entry), so an administrator re-approves before the seller can send or receive Omni again. Every ID upload is kept as an immutable record in `sellers/{uid}/governmentIds`: the seller sees only their current file, administrators can open every version from the seller's record. Nothing deletes an ID document.

**Email confirmation.** Signing up sends Firebase's confirmation email; every signed-in page redirects an unconfirmed member to `verify-email.html`, and every API refuses an unconfirmed account (`EMAIL_NOT_VERIFIED`) because the server reads `email_verified` from the verified ID token. Administrator emails are marked confirmed when provisioned. Sellers upload their ID from the dashboard after confirming, since uploads are refused until then.

**Firebase project.** One project, `tasara-hemabryt`, named in `backend/.firebaserc` and the web config; `npm run check` fails if they disagree. The three console-issued web values (`apiKey`, `messagingSenderId`, `appId`) must be pasted from Project settings → Your apps before go-live, and the Vercel service-account key and `FIREBASE_PROJECT_ID` must belong to this same project.

**Balance check.** `npm run reconcile:economy` runs a bounded balance check by default and reports PARTIAL when its document cap is reached. Use `npm run reconcile:economy -- --full` to rebuild every balance from the transaction records and compare all wallets and the total supply.

## Open items

- The long-lived service-account JSON should become a least-privilege role (Datastore user + Auth admin only) or workload identity federation, and be rotated.
- Counsel is reviewing the USD-denominated settlement model and the retention wording. The published Terms and Ask TASARA still say the maximum supply is 10,000 Omni; reword them now that the supply can be increased.
- Blocked accounts keep their email registered, so a blocked person cannot sign up again with it; unblock instead.

## Wallet reconciliation and Firestore read budget

The manual `reconcile:economy` command processes documents in 500-record pages and defaults to a maximum of 5,000 transaction records and 5,000 wallet records. It may read one additional probe document per collection to detect whether a cap has truncated the scan. A capped run reports `PARTIAL - NOT VERIFIED`; it does not compare balances or total supply as though the scan were complete. Use `npm run reconcile:economy -- --full` for a complete reconciliation. A full scan still incurs one Firestore document read per wallet and transaction and can consume a material part of the Spark daily read quota. Run it during a quiet period: paginated collection reads are not a point-in-time snapshot while transactions continue to be written.

Seller ID image uploads are optimised in the browser when the required image APIs are available. JPG, PNG and WEBP images larger than 500 KiB are converted to JPEG with a best-effort 500 KiB target. Resizing does not reduce the longest side below 1,400 pixels where the source dimensions allow it. PDFs are uploaded unchanged. The server remains authoritative and enforces its own accepted file types and 4 MiB body limit.
