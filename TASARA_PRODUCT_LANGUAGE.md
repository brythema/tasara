# TASARA — Canonical Product Language

This document is the source of truth for product terminology across the website, wallet, support content, Ask TASARA knowledge base and developer documentation.

## 1. Platform and asset identity

- **TASARA** is the platform/network.
- **Omni** is the name of the coin used within TASARA.
- **A unit** is a fractional denomination of an Omni coin. It is not a separate coin, currency or asset.
- **1 Omni = 1,000 units.**
- **1 unit = 0.001 Omni.**
- Users should see balances and transaction amounts expressed in **Omni**. Explanations may refer to units when describing the fractional denomination.

Never call the asset "TASARA Units". Never describe Omni as merely a receipt or voucher system. Omni receipts or transaction receipts are records of activity; they are not the coin itself.

## 2. Source build versus hosted release

This source build implements fractional Omni transfers to three decimal places, down to 0.001 Omni (one subunit). Values are stored as integer subunits: 1 Omni = 1,000 subunits. Amounts with more than three decimal places are rejected rather than rounded. These changes are not live on a hosted deployment until the source is reconciled with the deployment configuration, deployed and verified.

The fixed supply ceiling is 10,000 Omni, represented as 10,000,000 subunits in schema v2. Divisibility does not increase the number of whole Omni coins in the supply. New economies issue 10,000 Omni at genesis. Existing economies previously initialised at 5,000 Omni require the controlled one-time supply expansion procedure in `backend/docs/production-readiness.md`; do not edit the configuration or treasury balance manually.

## 3. Financial display and implementation language

- User-facing balance label: **Omni balance**.
- User-facing transfer action: **Send Omni** / **Receive Omni**.
- Transaction history: show the amount in Omni and identify whether it was sent or received.
- Current v1 API/storage identifiers such as `balanceUnits`, `amountUnits` and `TASARA_UNIT` are legacy schema names. Do not infer the economic meaning from those field names alone.
- Schema v2 stores new amounts and balances as integer subunits; browser decimal input is converted to canonical integer values before posting.
- Schema v1 wallet/config values are converted by the controlled migration. Historical v1 transaction headers and HMAC-signed ledger entries remain unchanged; read paths and reconciliation normalize them according to `schemaVersion`. New v2 ledger entries include `schemaVersion` in their canonical HMAC payload while v1 canonicalization remains unchanged. Take a backup, review the dry run, select the intended project explicitly and reconcile after applying the migration.

## 4. Platform role and restrictions

Omni is not a financial instrument. It is a TASARA network-only coin and may be used and transferred only within the TASARA network through supported platform functions. It cannot be transferred to external wallets, exchanged on public markets, redeemed for cash, or used outside TASARA. Do not describe it as legal tender, a bank deposit, an investment, a public currency, a security or a claim against TASARA for cash or other assets. The product description is not a substitute for independent legal analysis under applicable law.

Only describe allocations, transfer permissions, eligibility, freezes and reversals in ways supported by the current backend rules and approved policy. Every registration must record the accepted Terms and Privacy Policy versions and an explicit acknowledgement that Omni is restricted to the TASARA network. A Merchant Steward tier does not automatically credit Omni to a wallet; Omni reaches a wallet through an explicit Administrator allocation or an eligible member transfer.

## 5. Ask TASARA support handoff

- Official WhatsApp support number: **+234 704 019 6666**.
- The assistant may answer general questions using approved public knowledge.
- It must not claim to inspect private member balances, KYC files, passwords or account records.
- If retrieval confidence is low, it must say it does not have a verified answer and offer a WhatsApp handoff.
- WhatsApp handoff may include the visitor's question and the public page currently being viewed, but never secrets or private account data.

## 6. Ask TASARA implementation

The first no-API-key Ask TASARA release is a browser-side retrieval assistant. Its approved answers are curated in `assets/js/ask-tasara-knowledge.js`, based on public website copy, FAQ, Terms and current wallet implementation. It uses aliases, configured synonyms, page context and a confidence threshold; it is not a generative AI model and does not call a remote inference API.

The floating launcher replaces the old bottom-right community pill on public, sign-in, registration and member dashboard pages. Telegram community links remain available in the site navigation and Community page. The assistant shows source links, adapts suggested questions to the current page and can hand unanswered questions to WhatsApp support at +234 704 019 6666. It must never read or request private balances, passwords, one-time codes or KYC documents.


## 7. Authoring checklist

When creating or editing TASARA content, verify:

1. TASARA is named as the platform/network.
2. Omni is named as the coin.
3. Units are described as subdivisions of Omni, not as a separate asset.
4. The conversion 1 Omni = 1,000 units and 0.001 Omni = 1 unit is used consistently.
5. Describe 0.001 precision as implemented in this source build, and do not claim it is live on a hosted deployment until deployment verification is complete.
6. Every public description states that Omni is not a financial instrument and can only be used or transferred within TASARA.
7. Never promise public directory, booking or order-routing functionality until it is implemented and released.
8. No old copy calls Omni a receipt/voucher system or calls the coin "TASARA Units".
9. New members and existing members who have not accepted the current policy versions must complete separate Terms, Privacy Policy and Omni network-use acknowledgements before accessing their dashboard.
