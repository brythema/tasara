# TASARA backend

This directory contains the Firebase project configuration, Firestore rules and indexes, server-side account/economy services, and administrative scripts.

## Architecture

- `src/server/registration-service.mjs` owns registration and random account-code issuance and each member's empty wallet.
- `src/server/legal-acceptance-service.mjs` records current policy acceptance.
- `src/server/economy/` contains the wallet: one transfer service (anyone to anyone), reversal, supply, block/unblock, audit and the balance check.
- `../api/` exposes the authenticated serverless endpoints that call these services.
- `firestore.rules` keeps financial collections server-only and enforces profile access.
- `firestore.indexes.json` contains the composite indexes and TTL policy used by the application.

## Infrastructure

- Firebase Authentication handles member identity.
- Cloud Firestore stores profiles, seller applications and the permanent Omni transaction records.
- Private Vercel Blob stores Merchant Steward government-ID files. The browser accesses documents only through authenticated same-origin API routes.
- Vercel Node.js Functions execute the API routes in `../api/`.
- Firebase Storage is not used or configured.

## Administrative commands

Run these commands from this directory:

```bash
npm run check
npm run provision:admin -- admin@example.com "TASARA Administrator"
npm run bootstrap:economy -- --confirm
npm run reconcile:economy
npm run reconcile:economy -- --full
npm run backfill:account-codes
```

`bootstrap:economy` is a one-time operation that creates the treasury. `reconcile:economy` is a bounded, read-only balance check that reports PARTIAL rather than passing when a cap is reached. Add `--full` for a complete paginated scan (which reads every wallet and transaction document). More Omni is created from the Treasury page, not the command line. The account backfill is a controlled migration utility; run its dry-run first.

## Configuration

- `.env.example` lists backend environment variables without secret values.
- `firebase.json`, `.firebaserc`, `firestore.rules` and `firestore.indexes.json` are used by the Firebase CLI.
- `../assets/js/firebase/firebase-config.json` contains the public Firebase web-app configuration fetched by the browser at runtime.

Read `docs/setup.md`, `docs/data-model.md` and `docs/production-readiness.md` before changing infrastructure or wallet behavior.
