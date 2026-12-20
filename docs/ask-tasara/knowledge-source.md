# Ask TASARA — Current Knowledge Source

**Status:** approved product-information baseline for this source release.

## Entity glossary

**TASARA:** The economic network/platform operated by Iron Mint Stewardship Limited.

**Omni:** The coin used within the TASARA network. Omni is the asset/coin name; it is not a receipt or voucher product.

**Subunit:** A fractional denomination of Omni. 1 Omni = 1,000 subunits. One subunit equals 0.001 Omni.

**System Participant:** A general member/buyer.

**Merchant Steward:** A seller/business participant whose application requires administrative approval.

**Administrator:** An authorised TASARA operator responsible for approved operational actions such as Merchant Steward review and Omni allocations.

## Wallet facts

- The wallet accepts amounts from 0.001 Omni in increments of 0.001; amounts with more than three decimal places are rejected.
- Financial values are stored as integer subunits. The fixed maximum supply is 10,000 Omni (10,000,000 subunits).
- A Merchant Steward tier or member registration does not automatically credit Omni to a wallet.
- Omni reaches a wallet through an explicit Administrator allocation or an eligible member-to-member transfer.
- Eligibility, account status and transfer permissions are enforced by the backend.
- Members open the dedicated wallet page from their authenticated dashboard. The member wallet shows the balance, balance-visibility control and paginated transaction history; the administrator wallet provides treasury, allocation, member lookup and transaction review tools.
- A confirmed transfer is a permanent platform record. Corrections require an authorised Administrator reversal process; they are not ordinary cancellation.

## Account-code facts

- TASARA account codes are eight characters long and begin with an uppercase letter.
- Codes are generated randomly using a cryptographically secure random generator; they are not issued in registration order.
- A registry record binds each code to one member UID. A code is an account identifier, not a password or authentication credential.
- Legacy numeric account references are retained for audit history during the transition and are not issued as new public account codes.

## Support facts

- WhatsApp support: +234 704 019 6666.
- General support email: tasaraafrica@gmail.com.
- Telegram community: @TasaraHub.
- Official announcements: @TasaraOfficial.

## Suggested question intents

- `tasara_overview`: What is TASARA? What does TASARA do? Explain the platform.
- `omni_definition`: What is Omni? Is Omni a coin? Are Omni and units different?
- `omni_denomination`: How many subunits make one Omni? What is 0.001 Omni? Can I send a fraction?
- `wallet_access`: Where is my wallet? How do I open it?
- `wallet_balance`: How do I view or hide my Omni balance?
- `omni_send`: How do I send Omni? What account code do I need?
- `omni_receive`: How do I receive Omni?
- `transaction_history`: Where can I see sent and received Omni?
- `merchant_steward`: How do I become a Merchant Steward?
- `wallet_allocation`: How does Omni reach my wallet?
- `human_support`: Speak to a TASARA representative.

## Safe response for fractional-transfer questions

If a visitor asks whether they can send 0.001 Omni, answer: "Yes. Omni is divisible into 1,000 subunits, so 0.001 Omni is one subunit. The wallet accepts transfers down to 0.001 Omni, in increments of 0.001. Amounts with more than three decimal places are rejected."

## Fallback and escalation

When the assistant cannot find a source-supported answer, it must not guess. Say that it does not have a verified answer and offer to open WhatsApp with a prefilled message to +234 704 019 6666. Include only the visitor's question and public page context. Do not include credentials, balances, identification details or other private account data.

## First-release assistant implementation

The first Ask TASARA release is a browser-side retrieval assistant:

- Floating **Ask TASARA** launcher is included on public pages, sign-in and registration pages, and member and administrator pages.
- Page context is read from each page's `data-page` value. On long pages, the assistant also tracks the visible section heading and adjusts suggested questions.
- Answers are retrieved from the curated local knowledge module at `assets/js/ask-tasara-knowledge.js`. Each answer identifies its source and links to the relevant page or published document.
- The retrieval engine normalises text, recognises configured synonyms and aliases, scores matching knowledge entries, and uses a confidence threshold. It does not invent an answer when retrieval confidence is insufficient.
- No AI provider, model API, API key, server inference endpoint, external search service or chat-history storage is used. The knowledge module ships with the website and retrieval happens in the visitor's browser.
- A visitor can open WhatsApp support. The prefilled message includes the question and public page/section context only. Credentials and private account information are excluded.
- The assistant cannot read private account balances, ID documents, passwords or wallet records. It is informational only.

## Knowledge boundaries

The assistant responds only from curated source entries and approved page facts. It should escalate questions about personal account status, a specific balance, pending verification, private documents, unusual transaction cases, contractual interpretation, unpublished Merchant Steward terms, or anything that is not supported by a source. It must not ask visitors to provide passwords, OTPs, PINs or identity documents.

## Updating the knowledge base

When TASARA changes a feature or policy, update the relevant entry in `assets/js/ask-tasara-knowledge.js` and this source document. Do not describe a feature as available until the corresponding implementation is present and the release has been verified.
