/* Audit logging. Written inside the same Firestore transaction as the
   financial operation it describes, so an operation and its audit trail
   commit or fail together.

   Never place passwords, ID tokens, service-account data or government-ID
   information in audit records. */

import { Timestamp } from 'firebase-admin/firestore';

export function writeAudit(transaction, auditCollection, {
  action,
  actorUid,
  targetUid = null,
  transactionId = null,
  detail = ''
}) {
  transaction.set(auditCollection.doc(), {
    action,
    actorUid: actorUid || null,
    targetUid,
    transactionId,
    detail: String(detail || '').slice(0, 500),
    createdAt: Timestamp.fromDate(new Date())
  });
}
