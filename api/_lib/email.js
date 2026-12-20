import { FieldValue, Timestamp } from 'firebase-admin/firestore';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function emailContent(job) {
  const data = job.templateData || {};
  const name = escapeHtml(data.name || 'there');
  const businessName = escapeHtml(data.businessName || 'your business');
  const dashboardUrl = `${(process.env.APP_BASE_URL || 'https://tasara.africa').replace(/\/$/, '')}/dashboard-seller.html`;
  const reviewNote = String(data.reviewNote || '').trim();
  const safeNote = escapeHtml(reviewNote);

  if (job.template === 'seller_application_received') {
    return {
      subject: 'TASARA has received your Merchant Steward application',
      text: `Hello ${data.name || 'there'},\n\nTASARA has received your Merchant Steward application for ${data.businessName || 'your business'}. It is awaiting Administrator review. You can sign in to view your application status: ${dashboardUrl}\n\nTASARA Support`,
      html: `<p>Hello ${name},</p><p>TASARA has received your Merchant Steward application for <strong>${businessName}</strong>. Your application is awaiting Administrator review.</p><p>You can sign in to view your application status:</p><p><a href="${dashboardUrl}">Open your TASARA dashboard</a></p><p>TASARA Support</p>`
    };
  }

  if (job.template === 'seller_application_decision') {
    const approved = data.status === 'approved';
    const subject = approved
      ? 'Your TASARA Merchant Steward application has been approved'
      : 'An update on your TASARA Merchant Steward application';
    const outcome = approved
      ? `Your application for ${data.businessName || 'your business'} has been approved. Your Merchant Steward status is now active.`
      : `Your application for ${data.businessName || 'your business'} was not approved at this time. Please review the note below and contact TASARA Support if you need clarification.`;
    const noteText = reviewNote ? `\n\nAdministrator note: ${reviewNote}` : '';
    const noteHtml = reviewNote ? `<p><strong>Administrator note:</strong> ${safeNote}</p>` : '';
    return {
      subject,
      text: `Hello ${data.name || 'there'},\n\n${outcome}${noteText}\n\nView your application: ${dashboardUrl}\n\nTASARA Support`,
      html: `<p>Hello ${name},</p><p>${escapeHtml(outcome)}</p>${noteHtml}<p><a href="${dashboardUrl}">View your TASARA application</a></p><p>TASARA Support</p>`
    };
  }

  throw new Error('EMAIL_TEMPLATE_UNKNOWN');
}

export async function sendResendEmail({ to, subject, html, text, idempotencyKey }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM_EMAIL || '').trim();
  if (!apiKey || !from) {
    const error = new Error('Email delivery is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL.');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to))) {
    const error = new Error('The notification recipient email is invalid.');
    error.code = 'EMAIL_RECIPIENT_INVALID';
    throw error;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
    },
    body: JSON.stringify({ from, to: [to], subject, html, text })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('The email provider did not accept the notification.');
    error.code = `EMAIL_PROVIDER_${response.status}`;
    throw error;
  }
  return { id: payload.id || null };
}

/** Deliver one durable outbox item. A transaction claim prevents two Vercel
 * invocations from sending the same job concurrently. Resend idempotency is
 * keyed to the immutable outbox document ID to protect retry-after-timeout. */
export async function deliverEmailJob({ db, jobRef, now = Date.now() }) {
  const claimed = await db.runTransaction(async tx => {
    const snap = await tx.get(jobRef);
    if (!snap.exists) return null;
    const job = snap.data();
    if (job.status === 'sent') return null;
    const sendingAt = job.sendingAt instanceof Timestamp ? job.sendingAt.toMillis() : 0;
    if (job.status === 'sending' && sendingAt > now - 10 * 60 * 1000) return null;
    tx.update(jobRef, {
      status: 'sending',
      attempts: Number(job.attempts || 0) + 1,
      sendingAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    return { ...job, id: jobRef.id };
  });

  if (!claimed) return { sent: false, skipped: true };

  try {
    const content = emailContent(claimed);
    const result = await sendResendEmail({
      to: claimed.to,
      ...content,
      idempotencyKey: `tasara-${claimed.id}`
    });
    await jobRef.update({
      status: 'sent',
      providerMessageId: result.id,
      sentAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      lastErrorCode: FieldValue.delete()
    });
    return { sent: true, messageId: result.id };
  } catch (error) {
    await jobRef.update({
      status: 'pending',
      lastAttemptAt: FieldValue.serverTimestamp(),
      lastErrorCode: String(error?.code || 'EMAIL_DELIVERY_FAILED').slice(0, 80),
      updatedAt: FieldValue.serverTimestamp()
    });
    return { sent: false, queued: true, errorCode: String(error?.code || 'EMAIL_DELIVERY_FAILED') };
  }
}

export async function processEmailOutbox({ db, limit = 25 }) {
  const [pending, sending] = await Promise.all([
    db.collection('emailOutbox').where('status', '==', 'pending').limit(limit).get(),
    db.collection('emailOutbox').where('status', '==', 'sending').limit(limit).get()
  ]);
  const candidates = [...pending.docs];
  const staleThreshold = Date.now() - 10 * 60 * 1000;
  for (const snap of sending.docs) {
    const timestamp = snap.data().sendingAt;
    const millis = timestamp && typeof timestamp.toMillis === 'function' ? timestamp.toMillis() : 0;
    if (millis < staleThreshold) candidates.push(snap);
  }

  let sent = 0;
  let queued = 0;
  for (const snap of candidates.slice(0, limit)) {
    const result = await deliverEmailJob({ db, jobRef: snap.ref });
    if (result.sent) sent += 1;
    else if (result.queued) queued += 1;
  }
  return { examined: candidates.length, sent, queued };
}
