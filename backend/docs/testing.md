# Testing

```bash
npm ci                 # repo root: the api/ routes resolve their dependencies from here
cd backend && npm ci    # backend dependencies
npm run verify          # static checks + the full test suite
npm test                # tests only (node:test, no extra dependencies)
```

Both installs are required: without the repo-root `npm ci`, `test/routes.test.mjs` cannot load the `api/` handlers and fails with `ERR_MODULE_NOT_FOUND`.

## What the suite covers

| Area | File |
| --- | --- |
| Wallet end to end: set-up, registration wallet, anyone-to-anyone sends, allocations, idempotency, freeze, block, reversal, supply increase, history, balance check | `test/wallet.test.mjs` |
| Route level: error mapping, admin gate, member journey | `test/routes.test.mjs` |
| Seller edits return to pending | `test/seller-details.test.mjs` |
| Every raised error code maps to the right HTTP status | `test/error-codes.test.mjs` |
| Omni formatting and CSV safety | `test/frontend-omni-format.test.mjs`, `test/frontend-csv.test.mjs` |

## Important limitation

The tests run on an in-memory Firestore fake (`test/helpers/fake-firestore.mjs`). It enforces the rules that matter for correctness — reads before writes in a transaction, `create()` on an existing document fails, atomic commit/rollback, read-only transactions — but it **serialises transactions**, so it does **not** exercise real contention (aborts, retries, hot-document limits). Before trusting concurrency behaviour, run the same flows against the Firestore emulator (`firebase emulators:exec`, which needs Java) in CI, including many parallel transfers from one wallet and parallel allocations from the treasury.

## Adding a test for a new money operation

1. Build the world with `buildEconomy(db)`.
2. Assert the happy path, an idempotent replay (same key → same receipt, no second posting), and each refusal.
3. Finish with `reconcileEconomy({ db })` and assert `ok === true`.

## Balance check

Run `npm run reconcile:economy` whenever you want reassurance; it exits non-zero if any balance disagrees with the transaction records.
