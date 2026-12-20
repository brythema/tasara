# TASARA Firebase Data Model

## Users

`users/{uid}` is the account routing record.

- `role`: `buyer` | `seller` | `admin`
- `name`, `email`, `phone`, `address`
- `accountNumber`: eight-character, random account code beginning with a letter; stored as a string and registered immutably in `accountNumbers/{code}` (the collection name is retained for compatibility)
- `dateOfBirth`, `ageConfirmedAt`
- `termsAccepted`, `termsAcceptedAt`, `termsVersion`
- `privacyPolicyAccepted`, `privacyPolicyAcceptedAt`, `privacyPolicyVersion`
- `omniUseAcknowledged`, `omniUseAcknowledgedAt`, `omniUsePolicyVersion`
- `createdAt`, `updatedAt`

Policy versions are recorded by the Admin SDK on new registration or the authenticated existing-member acceptance route. Dashboard access is gated until all three current policy versions are accepted.

**Buyers and sellers both use this record for role routing. No account receives a tier here.** Seller tier lives only in `sellers/{uid}`.

## Buyers

`buyers/{uid}` contains buyer profile information.

- `name`, `email`, `phone`, `address`
- `accountNumber`
- `createdAt`, `updatedAt`

A buyer is active immediately after account creation. There is no buyer approval flow and no buyer tier. The dashboard contains the buyer-community Telegram button.

## Sellers

`sellers/{uid}` contains the Merchant Steward application.

- `name`, `email`, `phone`, `address`
- `businessName`, `businessLocation`
- `tier`: `1`–`4`
- `status`: `pending` | `approved` | `rejected`
- `governmentIdPath` (Vercel Blob URL), `governmentIdName`, `governmentIdType`
- `accountNumber`
- `reviewedAt`, `reviewedBy`, `reviewNote`
- `createdAt`, `updatedAt`

### Seller lifecycle

1. Register → Auth account + `users/{uid}` + `sellers/{uid}` are created atomically.
2. Seller starts as `pending`.
3. Admin dashboard listens to seller records in real time; pending applications appear immediately.
4. Admin reviews the government ID and chooses approve or reject.
5. Seller dashboard listens to `sellers/{uid}` and reflects the decision immediately.
6. Only an `approved` seller sees the active Merchant Steward access state and a live wallet.

### Seller self-edit rules (who can de-approve)

- Any real seller detail edit (name/phone/address/business name/business location) returns the application to `pending` and requires administrator re-approval.
- A **business/KYC** edit (business fields, government ID fields) always re-enters review as `pending`.
- Self-approval and self-rejection are impossible in every state.

Firestore real-time listeners keep seller status current in the dashboard. Separately, application receipt and approve/reject messages are sent through the server-only `emailOutbox` and the configured Resend provider; failed sends remain queued for retry.

## Seller tiers

| Tier | Name | Stake | Scope |
|---|---|---:|---|
| 1 | Micro-Steward | $50 | Student ventures & individual contractors |
| 2 | Essential Steward | $200 | Daily goods, food & primary commodities |
| 3 | Strategic Steward | $500 | Consultancy, technology & specialist services |
| 4 | Foundational Steward | $1,000+ | Infrastructure, bulk supply & institutional partners |

Only sellers have tiers. No Naira amounts are used. A tier is profile metadata only — it never issues or allocates Omni automatically.

## Seller government ID (Vercel Blob)

The ID is uploaded through `api/tdoc-upload.js` into a PRIVATE Vercel Blob store. `governmentIdPath` holds the blob URL (the capability, embedding the unguessable UID).

- Rules refuse any value that is not on the private blob store host family OR not under the uploader's own `seller-government-id/{uid}/` path.
- The tdoc endpoints enforce the private Vercel Blob hostname family and verify every caller with the Admin SDK (Authorization header only — no tokens in URLs).
- Reads are admin-only and streamed server-side with `no-store`/`no-referrer` headers.

## Legal acceptance and email outboxes

| Collection | Purpose |
|---|---|
| `legalAcceptanceLogs/{eventId}` | Server-only append-only record of each current Terms, Privacy Policy and Omni network-use acceptance, including accepted versions, role, age-confirmation flag and server timestamp. Date of birth remains on the member profile and is deliberately not duplicated in the immutable consent log. |
| `emailOutbox/{jobId}` | Server-only idempotent transactional-email jobs; status progresses through pending/sending/sent and failed sends are retried by the scheduled maintenance route. |
| `sellers/{uid}/governmentIds/{version}` | One immutable record per government-ID upload (`url`, `name`, `type`, `uploadedAt`). Administrator read only; written by `api/tdoc-upload`. The seller record points at the newest one. |

## Blocked accounts

Records are never deleted. Blocking an account (server-side, `admin-block-account`) sets `accountStatus: "blocked"` on `users/{uid}` and the buyer or seller record, freezes the wallet and disables the Firebase sign-in. Unblocking sets everything back. Clients cannot change `accountStatus`; the rules and every API refuse a blocked account.

## Economy (wallet) collections

Omni amounts are stored as integer subunits: 1 Omni = 1,000 subunits, so 0.001 Omni is the smallest amount. The starting supply is 10,000 Omni and an administrator can increase it. The browser never reads or writes these collections: Firestore rules deny all access and every operation goes through the authenticated `/api/v1` backend.

| Collection / document | Purpose |
|---|---|
| `economyConfig/main` | `initialised`, `unitCode` (`OMNI`) and `totalSupplyUnits`. |
| `wallets/{uid}` | `ownerUid`, `accountType`, `accountNumber`, `balanceUnits` (never negative), `status` (`active` / `frozen`). Created empty and active when a member registers. |
| `wallets/_treasury` | The one shared administrator wallet that holds all unallocated Omni. |
| `transactions/{id}` | The permanent record. One document per movement; never edited or deleted. Types: `SUPPLY`, `ADMIN_ALLOCATION`, `MEMBER_TRANSFER`, `REVERSAL`. Holds from/to, amount, memo, the actor, balances after, `participants` (for history queries) and `reversedBy` once reversed. The document id is derived from the client's Idempotency-Key, so a retried request returns the original receipt instead of paying twice. |
| `auditLogs/{auditId}` | Who did what, when and why (allocations, reversals, freezes, blocks, supply increases, ID views, seller edits). |

**Rules of the wallet**

1. Anyone can send to anyone (buyer, seller, administrator). Sellers must be approved first. An administrator account is the treasury.
2. A frozen wallet cannot send or receive. A blocked account cannot do anything.
3. A reversal moves the Omni back as a new linked record and is refused if the receiver no longer has the funds. A transaction can be reversed once.
4. `npm run reconcile:economy` rebuilds all balances from `transactions` and checks they match the wallets and the total supply.
