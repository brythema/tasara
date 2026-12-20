# TASARA 1.4.0

TASARA is an economic network platform operated by Iron Mint Stewardship Limited. This source contains the public website, member/admin account experiences, Merchant Steward verification flow, Ask TASARA knowledge assistant and server-authoritative Omni wallet.

## Current product

- System Participant (buyer) and Merchant Steward (seller) registration and dashboards. Buyers get an empty, active wallet the moment they register; sellers get theirs once an administrator approves them, and any edit a seller makes sends them back to review.
- Administrator review of Merchant Steward applications and private government-ID documents.
- One simple Omni wallet: anyone can send Omni to anyone, administrators allocate Omni from the treasury, reverse transactions, freeze wallets and block accounts, and every transaction is kept permanently.
- Ask TASARA, a curated browser-side knowledge assistant. It is not a generative AI service and cannot access private wallet or identity data.
- Omni is a TASARA-network-only coin, not a financial instrument or external payment method. The starting supply is 10,000 Omni and an administrator can increase it.

See `BUILD_REVIEW.md` for what changed in 1.4.0.

## Source map

| Area | Location |
|---|---|
| Public pages and member/admin screens | Root `*.html` files |
| Browser behavior | `assets/js/` |
| Shared presentation | `assets/css/` |
| Public legal documents and their editable sources | `assets/docs/` |
| Serverless API routes | `api/` |
| Server-authoritative economy and account services | `backend/src/server/` |
| Shared backend constants | `backend/src/shared/` |
| Firestore rules, indexes and Firebase CLI configuration | `backend/` |
| Operational scripts | `backend/scripts/` |
| Product terminology | `TASARA_PRODUCT_LANGUAGE.md` |
| Deployment and recovery instructions | `backend/docs/` |

## Local setup

1. Use the Node.js version declared in the root and backend `package.json` files.
2. Install root dependencies with `npm ci` for the Vercel API functions.
3. Install backend dependencies with `cd backend && npm ci` for Firebase CLI and administrative scripts.
4. Configure the Firebase web app in `assets/js/firebase/firebase-config.json`.
5. Configure server-only values from `backend/.env.example` in the deployment environment or local backend environment.
6. Read `backend/docs/setup.md` and `backend/docs/production-readiness.md` before deploying or running administrative operations.

Run `npm run verify` from `backend/` to run the static checks and the test suite. For a new Firebase project, deploy the rules and indexes, then run `npm run bootstrap:economy -- --confirm` once from `backend/` to create the treasury.

## Important boundaries

- This release is not a public marketplace: it does not include a public merchant directory, public product/service listings, booking/request flows, order routing or delivery/sales verification.
- Omni starts at 10,000 and can be increased by an administrator. It is a TASARA-network-only unit, not a financial instrument, cash balance, external payment method or investment.

- Member-facing browsers do not write financial records directly. Wallet operations go through authenticated server APIs.
- Firebase Authentication handles sign-in. Firestore rules protect profile access; economy collections are server-only.
- Seller government-ID documents use a private Vercel Blob store. Firebase Storage is not configured or used.
- Never commit service-account files, private API keys, production environment files.
