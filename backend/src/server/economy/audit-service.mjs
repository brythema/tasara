/* Read-only administrator view over the append-only audit trail.
   Audit records remain server-written and are returned with a deliberately
   small allowlist of fields; credentials, document URLs and private KYC data
   are never included in this response. */
import { Timestamp } from 'firebase-admin/firestore';
import { errors } from './errors.mjs';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
const AUDIT_ID = /^[A-Za-z0-9_-]{6,128}$/;

function toIso(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return null;
}

function parseLimit(raw) {
  const value = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isSafeInteger(value) || value <= 0) return DEFAULT_LIMIT;
  return Math.min(value, MAX_LIMIT);
}

function decodeCursor(cursor) {
  if (!cursor) return null;
  if (typeof cursor !== 'string' || cursor.length > 512) {
    throw errors.validation('Invalid audit pagination cursor.');
  }
  let raw;
  try {
    raw = Buffer.from(cursor, 'base64url').toString('utf8');
  } catch {
    throw errors.validation('Invalid audit pagination cursor.');
  }
  const separator = raw.indexOf('|');
  if (separator < 1) throw errors.validation('Invalid audit pagination cursor.');
  const millis = Number(raw.slice(0, separator));
  const id = raw.slice(separator + 1);
  if (!Number.isSafeInteger(millis) || millis <= 0 || !AUDIT_ID.test(id)) {
    throw errors.validation('Invalid audit pagination cursor.');
  }
  return { timestamp: Timestamp.fromMillis(millis), id };
}

function encodeCursor(createdAt, id) {
  const millis = createdAt && typeof createdAt.toMillis === 'function'
    ? createdAt.toMillis()
    : createdAt instanceof Date ? createdAt.getTime() : 0;
  if (!Number.isSafeInteger(millis) || millis <= 0 || !AUDIT_ID.test(id)) return null;
  return Buffer.from(`${millis}|${id}`, 'utf8').toString('base64url');
}

export async function listAdminAuditEvents({ db, limit, cursor } = {}) {
  const pageSize = parseLimit(limit);
  const decoded = decodeCursor(cursor);
  let query = db.collection('auditLogs').orderBy('createdAt', 'desc').limit(pageSize);
  if (decoded) query = query.startAfter(decoded.timestamp, decoded.id);

  const snapshot = await query.get();
  const items = snapshot.docs.map(docSnap => {
    const data = docSnap.data() || {};
    return {
      id: docSnap.id,
      action: String(data.action || 'UNKNOWN').slice(0, 80),
      actorUid: data.actorUid ? String(data.actorUid).slice(0, 128) : null,
      targetUid: data.targetUid ? String(data.targetUid).slice(0, 128) : null,
      transactionId: data.transactionId ? String(data.transactionId).slice(0, 128) : null,
      detail: String(data.detail || '').slice(0, 500),
      createdAt: toIso(data.createdAt)
    };
  });

  const last = snapshot.docs[snapshot.docs.length - 1];
  const nextCursor = last && snapshot.size === pageSize
    ? encodeCursor(last.data().createdAt, last.id)
    : null;
  return { items, nextCursor };
}
