import { createHash } from 'node:crypto';
import { errors } from '../../backend/src/server/economy/errors.mjs';

/**
 * Enforces a Firestore-backed per-user/action window. Keys are hashed so the
 * limiter collection does not expose raw UIDs or action metadata. Failures in
 * the limiter fail closed: the financial/document operation is not executed.
 */
export async function enforceRateLimit({ db, uid, action, limit, windowMs }) {
  if (!db || !uid || !action || !Number.isSafeInteger(limit) || limit < 1
      || !Number.isSafeInteger(windowMs) || windowMs < 1000) {
    throw errors.internal('Rate limiting is not configured correctly.');
  }

  const digest = createHash('sha256').update(`${uid}:${action}`).digest('hex');
  const ref = db.collection('apiRateLimits').doc(digest);
  const now = Date.now();

  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() : null;
    const start = Number(data?.windowStartedAtMs || 0);
    const count = Number(data?.count || 0);

    if (!snapshot.exists || !Number.isSafeInteger(start) || now - start >= windowMs) {
      transaction.set(ref, {
        uidHash: digest,
        action,
        windowStartedAtMs: now,
        count: 1,
        expiresAt: new Date(now + windowMs * 2),
        updatedAt: new Date(now)
      });
      return;
    }

    if (!Number.isSafeInteger(count) || count >= limit) {
      throw errors.rateLimited('You have made too many requests. Please wait before trying again.');
    }

    transaction.update(ref, {
      count: count + 1,
      expiresAt: new Date(start + windowMs * 2),
      updatedAt: new Date(now)
    });
  });
}
