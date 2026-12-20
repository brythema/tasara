/* Sending Omni. One function moves Omni between ANY two eligible accounts: buyer, seller or
   administrator, in any direction.

     - An administrator's wallet is the shared treasury. An administrator "sending" is an allocation
       (the record is typed ADMIN_ALLOCATION); anyone sending to an administrator account credits it.
     - Both sides must be open accounts; a seller must be approved. A frozen wallet cannot send or
       receive. Balances can never go below zero.
     - Everything happens in ONE Firestore transaction: the balances, the permanent transaction record
       and the audit entry commit together or not at all.
     - The client's Idempotency-Key becomes the transaction id, so a double-tap or a retry after a lost
       response returns the original receipt instead of sending twice. */

import { TRANSACTION_TYPE, AUDIT_ACTION, MEMO_LIMITS } from './constants.mjs';
import { errors } from './errors.mjs';
import { ensureHolderEligible, makeTransactionReader } from './eligibility.mjs';
import { assertOmniAmount, assertAccountNumber, assertRequestKey, cleanMemo } from './validation.mjs';
import {
  walletRef, transactionsCollection, auditCollection, readWallet, resolveAccountHolder,
  trustedTimestamp, newWalletDoc, buildTransactionDoc, receiptFromTransaction, partyOf
} from './store.mjs';
import { writeAudit } from './audit.mjs';
import { formatOmniAmount } from './units.mjs';

const SEND_TYPES = [TRANSACTION_TYPE.MEMBER_TRANSFER, TRANSACTION_TYPE.ADMIN_ALLOCATION];

export async function sendOmni({
  db,
  actorUid,
  recipientAccountNumber,
  amountOmni,
  memo,
  settlementReference = '',
  idempotencyKey,
  adminOnly = false
}) {
  if (!actorUid) throw errors.unauthenticated();
  const amountUnits = assertOmniAmount(amountOmni);
  const recipientCode = assertAccountNumber(recipientAccountNumber, { label: 'Recipient account number' });
  const key = assertRequestKey(idempotencyKey);

  return db.runTransaction(async transaction => {
    const read = makeTransactionReader(transaction, db);
    const txRef = transactionsCollection(db).doc(`txn_${key}`);

    // A repeat of the same request returns the original receipt.
    const existing = await transaction.get(txRef);
    if (existing.exists) {
      const data = existing.data();
      const same = data.actorUid === actorUid && data.toAccountNumber === recipientCode
        && data.amountUnits === amountUnits && SEND_TYPES.includes(data.type);
      if (!same) {
        throw errors.conflict('This request was already used for a different action. Start a new transfer.', 'IDEMPOTENCY_CONFLICT');
      }
      return { ...receiptFromTransaction(data), replayed: true };
    }

    const sender = await ensureHolderEligible(read, actorUid);
    if (adminOnly && sender.role !== 'admin') {
      throw errors.forbidden('Administrator access is required for this action.', 'ADMIN_REQUIRED');
    }
    const found = await resolveAccountHolder(db, recipientCode, transaction);
    if (!found) throw errors.notFound('No TASARA account matches that account code.', 'MEMBER_NOT_FOUND');
    const recipient = await ensureHolderEligible(read, found.uid, { who: 'That account' });
    if (sender.walletId === recipient.walletId) {
      throw errors.validation('You cannot send Omni to your own account.', 'SELF_TRANSFER');
    }

    const fromAdmin = sender.role === 'admin';
    const cleanedMemo = cleanMemo(memo, {
      required: adminOnly,
      maxLength: fromAdmin ? MEMO_LIMITS.ALLOCATION : MEMO_LIMITS.TRANSFER,
      label: adminOnly ? 'Allocation memo' : 'Transfer note'
    });
    const reference = cleanMemo(settlementReference, { maxLength: MEMO_LIMITS.SETTLEMENT_REFERENCE, label: 'Reference' });

    const [senderWallet, recipientWallet] = await Promise.all([
      readWallet(read, sender.walletId),
      readWallet(read, recipient.walletId)
    ]);

    if (!senderWallet) {
      throw fromAdmin
        ? errors.conflict('The Omni wallet has not been set up yet.', 'ECONOMY_NOT_INITIALISED')
        : errors.conflict('You do not have enough Omni available for this transfer.', 'INSUFFICIENT_FUNDS');
    }
    if (senderWallet.status === 'frozen') {
      throw errors.conflict('Your wallet is frozen, so sending is paused. Contact TASARA support.', 'FROZEN_WALLET');
    }
    if (recipientWallet && recipientWallet.status === 'frozen') {
      throw errors.conflict('That wallet is frozen and cannot receive Omni right now.', 'FROZEN_WALLET');
    }
    if (senderWallet.balanceUnits < amountUnits) {
      throw fromAdmin
        ? errors.conflict('The treasury does not have enough Omni for this.', 'TREASURY_SHORTAGE')
        : errors.conflict('You do not have enough Omni available for this transfer.', 'INSUFFICIENT_FUNDS');
    }

    const senderAfter = senderWallet.balanceUnits - amountUnits;
    const recipientAfter = (recipientWallet ? recipientWallet.balanceUnits : 0) + amountUnits;
    const createdAt = trustedTimestamp();
    const type = fromAdmin ? TRANSACTION_TYPE.ADMIN_ALLOCATION : TRANSACTION_TYPE.MEMBER_TRANSFER;
    const doc = buildTransactionDoc({
      transactionId: txRef.id,
      type,
      amountUnits,
      from: partyOf(sender),
      to: partyOf(recipient),
      actorUid,
      memo: cleanedMemo,
      reference,
      fromBalanceAfterUnits: senderAfter,
      toBalanceAfterUnits: recipientAfter,
      createdAt
    });

    transaction.update(walletRef(db, sender.walletId), { balanceUnits: senderAfter, updatedAt: createdAt });
    if (recipientWallet) {
      transaction.update(walletRef(db, recipient.walletId), { balanceUnits: recipientAfter, updatedAt: createdAt });
    } else {
      transaction.set(walletRef(db, recipient.walletId), {
        ...newWalletDoc({ ownerUid: found.uid, accountNumber: recipient.accountNumber }),
        balanceUnits: recipientAfter
      });
    }
    transaction.create(txRef, doc);
    writeAudit(transaction, auditCollection(db), {
      action: fromAdmin ? AUDIT_ACTION.ADMIN_ALLOCATION_POSTED : AUDIT_ACTION.MEMBER_TRANSFER_POSTED,
      actorUid,
      targetUid: found.uid,
      transactionId: txRef.id,
      detail: `${fromAdmin ? 'Allocated' : 'Sent'} ${formatOmniAmount(amountUnits)} Omni to ${recipientCode}.${cleanedMemo ? ` ${cleanedMemo}` : ''}`
    });
    return { ...receiptFromTransaction(doc), replayed: false };
  });
}
