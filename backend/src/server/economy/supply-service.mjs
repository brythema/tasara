/* Creating Omni. The first call sets up the economy (10,000 Omni into the treasury); later calls
   increase the supply by whatever amount an administrator chooses. Each one is a permanent SUPPLY
   record, and the running total lives on economyConfig/main. */

import { TRANSACTION_TYPE, AUDIT_ACTION, MEMO_LIMITS, INITIAL_SUPPLY_OMNI, TREASURY_ACCOUNT_ID, UNIT_CODE } from './constants.mjs';
import { errors } from './errors.mjs';
import { makeTransactionReader } from './eligibility.mjs';
import { assertOmniAmount, assertRequestKey, cleanMemo } from './validation.mjs';
import {
  walletRef, configRef, transactionsCollection, auditCollection, readWallet, readEconomyConfig,
  trustedTimestamp, newWalletDoc, buildTransactionDoc, receiptFromTransaction, ISSUANCE_PARTY, TREASURY_PARTY
} from './store.mjs';
import { writeAudit } from './audit.mjs';
import { formatOmniAmount, storedUnits } from './units.mjs';

async function issue({ db, actorUid, amountUnits, reason, docKey, initial }) {
  return db.runTransaction(async transaction => {
    const read = makeTransactionReader(transaction, db);
    const txRef = transactionsCollection(db).doc(`sup_${docKey}`);

    const existing = await transaction.get(txRef);
    if (existing.exists && initial) {
      throw errors.conflict('The Omni wallet is already set up. Use an increase to add more Omni.', 'GENESIS_EXISTS');
    }
    if (existing.exists) {
      const data = existing.data();
      if (data.actorUid !== (actorUid || null) || data.amountUnits !== amountUnits) {
        throw errors.conflict('This request was already used for a different action.', 'IDEMPOTENCY_CONFLICT');
      }
      return { ...receiptFromTransaction(data), replayed: true };
    }

    const config = await readEconomyConfig(read);
    if (initial && config && config.initialised === true) {
      throw errors.conflict('The Omni wallet is already set up. Use an increase to add more Omni.', 'GENESIS_EXISTS');
    }
    if (!initial && (!config || config.initialised !== true)) {
      throw errors.conflict('The Omni wallet has not been set up yet.', 'ECONOMY_NOT_INITIALISED');
    }
    const treasury = await readWallet(read, TREASURY_ACCOUNT_ID);

    const totalBefore = config ? storedUnits(config.totalSupplyUnits) : 0;
    const totalAfter = totalBefore + amountUnits;
    const treasuryBefore = treasury ? treasury.balanceUnits : 0;
    const treasuryAfter = treasuryBefore + amountUnits;
    if (!Number.isSafeInteger(totalAfter) || !Number.isSafeInteger(treasuryAfter)) {
      throw errors.validation('That amount is too large.', 'INVALID_AMOUNT');
    }
    const createdAt = trustedTimestamp();

    const doc = buildTransactionDoc({
      transactionId: txRef.id,
      type: TRANSACTION_TYPE.SUPPLY,
      amountUnits,
      from: ISSUANCE_PARTY,
      to: TREASURY_PARTY,
      actorUid,
      memo: reason,
      fromBalanceAfterUnits: null,
      toBalanceAfterUnits: treasuryAfter,
      createdAt
    });

    transaction.set(configRef(db), {
      initialised: true,
      unitCode: UNIT_CODE,
      totalSupplyUnits: totalAfter,
      createdAt: config?.createdAt || createdAt,
      updatedAt: createdAt
    });
    if (treasury) {
      transaction.update(walletRef(db, TREASURY_ACCOUNT_ID), { balanceUnits: treasuryAfter, updatedAt: createdAt });
    } else {
      transaction.set(walletRef(db, TREASURY_ACCOUNT_ID), {
        ...newWalletDoc({ accountType: 'treasury' }),
        balanceUnits: treasuryAfter
      });
    }
    transaction.create(txRef, doc);
    writeAudit(transaction, auditCollection(db), {
      action: AUDIT_ACTION.SUPPLY_ISSUED,
      actorUid,
      transactionId: txRef.id,
      detail: `${initial ? 'Set up' : 'Increased'} the Omni supply by ${formatOmniAmount(amountUnits)}. Total is now ${formatOmniAmount(totalAfter)}.${reason ? ` ${reason}` : ''}`
    });
    return { ...receiptFromTransaction(doc), totalSupplyUnits: totalAfter, replayed: false };
  });
}

/* One-time set-up (scripts/bootstrap-economy.mjs). */
export async function initialiseEconomy({ db, amountOmni = INITIAL_SUPPLY_OMNI } = {}) {
  return issue({ db, actorUid: null, amountUnits: assertOmniAmount(amountOmni), reason: 'Initial Omni supply', docKey: 'initial', initial: true });
}

/* Administrator increases the total supply. The new Omni lands in the treasury. */
export async function increaseSupply({ db, actorUid, amountOmni, reason, idempotencyKey }) {
  if (!actorUid) throw errors.unauthenticated();
  return issue({
    db,
    actorUid,
    amountUnits: assertOmniAmount(amountOmni),
    reason: cleanMemo(reason, { required: true, maxLength: MEMO_LIMITS.ALLOCATION, label: 'Reason' }),
    docKey: assertRequestKey(idempotencyKey),
    initial: false
  });
}
