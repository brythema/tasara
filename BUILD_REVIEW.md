# TASARA 1.4.0 — simplified wallet

## Why

The 1.3.x wallet was built like a bank: signed hash-chained ledger, double-entry postings, a proposed ten-minute second-factor rule for administrators, rate limits on every wallet call, and a supply-expansion migration. The 1.4.0 server does not enforce a second-factor or recent-sign-in gate, and the client uses Firebase email/password sign-in with server-verified administrator claims. TASARA is a small community network using Omni units, not money, so the additional wallet machinery was unnecessary.

## What the product does now

- Buyer, seller, administrator. Only sellers need approval. A seller can sign up and upload documents, but the wallet and the community stay locked until an administrator approves; any edit sends the seller back to pending.
- Registering creates the member's wallet, empty and active.
- Anyone can send Omni to anyone (buyer, seller, administrator). Sellers must be approved first.
- Administrators allocate Omni from the treasury, reverse a transaction, freeze a wallet, block or unblock an account, and increase the total supply (10,000 to start).
- Every transaction is stored permanently in one `transactions` collection. Nothing edits or deletes it.
- The Omni coin art appears on the wallet, the treasury and both member dashboards.

## What was removed

- The unused ten-minute second-factor gate and authenticator UI; administrators use email/password sign-in.
- Rate limits on wallet and admin calls (registration, legal acceptance, seller edits and ID upload keep theirs).
- The HMAC ledger, ledger entries, key rotation, idempotency and reversal side collections, the supply-expansion and wallet-v2 migration tools.
- Close-account (sweep and delete the sign-in). It is replaced by a reversible block/unblock.
- The "who may send to whom" matrix.

## Behaviour to be aware of

- All administrator accounts share one treasury wallet. An administrator "sending" Omni is an allocation from the treasury; Omni sent to an administrator's account number goes into the treasury.
- A frozen wallet can neither send nor receive. (Before, it could still receive.)
- A reversal is refused if the receiver has already spent the Omni. Freeze the wallet instead.
- Amounts keep three decimal places (0.001 Omni).
- No migration of live v1/v2 data is included; this build assumes a fresh Firebase project.
- The published Terms and Ask TASARA still say the maximum supply is 10,000 Omni. Reword them before increasing the supply.

## Operational limits in the simplified build

- The browser authentication flow uses Firebase email/password only. Administrator API access is still enforced on the server using the Firebase admin claim, the live user role and current legal acceptance; there is no client TOTP enrolment or challenge flow. Resolve any legacy MFA enrolments on existing administrator accounts through the supported Firebase administrative process before switching them to this client.
- The manual reconciliation command defaults to 5,000 transaction documents and 5,000 wallet documents in 500-record pages. A capped run is reported as PARTIAL and cannot be mistaken for a completed balance check. Use `npm run reconcile:economy -- --full` for a full paginated scan; this still reads every document and should be run during a quiet period.
- Large JPG, PNG and WEBP government-ID images are optimised to a best-effort 500 KB target in the browser before upload. PDFs are not altered, and the server continues to enforce the 4 MB upload cap.

## Deploying

1. `firebase deploy --only firestore:rules,firestore:indexes` from `backend/`.
2. `npm run bootstrap:economy -- --confirm` once.
3. `npm run verify` any time (static checks and 43 tests).
