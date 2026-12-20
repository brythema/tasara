/* Administrator reversal. Moves the Omni of an earlier transfer or allocation back, as a NEW linked
   record; the original stays on file and is only marked with the id of its reversal.

     - Only a MEMBER_TRANSFER or ADMIN_ALLOCATION can be reversed, and only once.
     - It works even when a wallet is frozen or an account is blocked: it is an administrator
       correction.
     - If the person who received the Omni has already spent it, the reversal is refused
       (a balance never goes below zero). */

import { TRANSACTION_TYPE, REVERSIBLE_TRANSACTION_TYPES, AUDIT_ACTION, MEMO_LIMITS } from './constants.mjs';
import { errors } from './errors.mjs';
import { makeTransactionReader } from './eligibility.mjs';
import { assertRequestKey, cleanMemo } from './validation.mjs';
import {
  walletRef, transactionsCollection, auditCollection, readWallet, trustedTimestamp,
  buildTransactionDoc, receiptFromTransaction
} from './store.mjs';
import { writeAudit } from './audit.mjs';
import { formatOmniAmount } from './units.mjs';

const TRANSACTION_ID = /^[A-Za-z0-9_-]{6,160}$/;

export async function reverseTransaction({ db, actorUid, originalTransactionId, reason, idempotencyKey }) {
  if (!actorUid) throw errors.unauthenticated();
  const originalId = typeof originalTransactionId === 'string' ? originalTransactionId.trim() : '';
  if (!TRANSACTION_ID.test(originalId)) throw errors.validation('A valid transaction reference is required.', 'MISSING_FIELD');
  const cleanReason = cleanMemo(reason, { required: true, maxLength: MEMO_LIMITS.REVERSAL_REASON, label: 'Reversal reason' });
  const key = assertRequestKey(idempotencyKey);

  return db.runTransaction(async transaction => {
    const read = makeTransactionReader(transaction, db);
    const reversalRef = transactionsCollection(db).doc(`rev_${key}`);

    const existing = await transaction.get(reversalRef);
    if (existing.exists) {
      const data = existing.data();
      if (data.actorUid !== actorUid || data.reversalOfTransactionId !== originalId) {
        throw errors.conflict('This request was already used for a different action. Start a new reversal.', 'IDEMPOTENCY_CONFLICT');
      }
      return { ...receiptFromTransaction(data), replayed: true };
    }

    const originalSnap = await transaction.get(transactionsCollection(db).doc(originalId));
    if (!originalSnap.exists) throw errors.notFound('That transaction could not be found.', 'TRANSACTION_NOT_FOUND');
    const original = originalSnap.data();
    if (!REVERSIBLE_TRANSACTION_TYPES.includes(original.type)) {
      throw errors.validation('Only transfers and allocations can be reversed.', 'NON_REVERSIBLE_TRANSACTION');
    }
    if (original.reversedBy) {
      throw errors.conflict('That transaction has already been reversed.', 'DUPLICATE_REVERSAL');
    }

    // The receiver gives the Omni back; the original sender gets it.
    const [giver, taker] = await Promise.all([
      readWallet(read, original.toAccountId),
      readWallet(read, original.fromAccountId)
    ]);
    if (!giver || !taker) throw errors.notFound('One of the wallets in that transaction could not be found.', 'WALLET_NOT_FOUND');
    if (giver.balanceUnits < original.amountUnits) {
      throw errors.conflict(
        `The receiving wallet only holds ${formatOmniAmount(giver.balanceUnits)} Omni now, so ${formatOmniAmount(original.amountUnits)} Omni cannot be taken back.`,
        'INSUFFICIENT_FUNDS'
      );
    }

    const giverAfter = giver.balanceUnits - original.amountUnits;
    const takerAfter = taker.balanceUnits + original.amountUnits;
    const createdAt = trustedTimestamp();
    const doc = buildTransactionDoc({
      transactionId: reversalRef.id,
      type: TRANSACTION_TYPE.REVERSAL,
      amountUnits: original.amountUnits,
      from: { walletId: original.toAccountId, name: original.toName, accountNumber: original.toAccountNumber },
      to: { walletId: original.fromAccountId, name: original.fromName, accountNumber: original.fromAccountNumber },
      actorUid,
      memo: cleanReason,
      fromBalanceAfterUnits: giverAfter,
      toBalanceAfterUnits: takerAfter,
      reversalOfTransactionId: originalId,
      createdAt
    });

    transaction.update(walletRef(db, original.toAccountId), { balanceUnits: giverAfter, updatedAt: createdAt });
    transaction.update(walletRef(db, original.fromAccountId), { balanceUnits: takerAfter, updatedAt: createdAt });
    transaction.update(transactionsCollection(db).doc(originalId), { reversedBy: reversalRef.id, reversedAt: createdAt });
    transaction.create(reversalRef, doc);
    writeAudit(transaction, auditCollection(db), {
      action: AUDIT_ACTION.TRANSACTION_REVERSED,
      actorUid,
      targetUid: null,
      transactionId: reversalRef.id,
      detail: `Reversed ${originalId} (${formatOmniAmount(original.amountUnits)} Omni). ${cleanReason}`
    });
    return { ...receiptFromTransaction(doc), replayed: false };
  });
}
