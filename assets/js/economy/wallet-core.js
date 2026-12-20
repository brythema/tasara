/* Shared wallet helpers used by the member wallet (wallet.js) and the
   treasury page (treasury.js). Presentation helpers only: nothing
   in this module talks to the backend or holds financial state. */

export const MASKED_AMOUNT = '••••••';

/* Persisted wallet values are integer subunits: 1 Omni = 1,000 subunits. */
export function formatOmni(value) {
  const subunits = Number(value);
  if (!Number.isSafeInteger(subunits)) return '—';
  return new Intl.NumberFormat('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 3 })
    .format(subunits / 1000);
}

export function parseOmniInput(value) {
  const text = typeof value === 'string' ? value.trim() : String(value ?? '');
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] || '').padEnd(3, '0') || 0);
  const subunits = whole * 1000 + fraction;
  return Number.isSafeInteger(subunits) && subunits > 0 ? subunits : null;
}

export function canonicalOmniInput(value) {
  const subunits = parseOmniInput(value);
  if (subunits === null) return null;
  const whole = Math.floor(subunits / 1000);
  const fraction = String(subunits % 1000).padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function formatAccountNumber(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value).trim().toUpperCase();
}

export function formatDateTime(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }).format(date);
}

export const onReady = fn => (document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', fn, { once: true })
  : fn());

export function createToaster(element) {
  let timer = null;
  return function showToast(message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle('is-error', isError);
    element.classList.add('show');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => element.classList.remove('show'), 3600);
  };
}

/* Copies text with a textarea fallback. Resolves to true when copied. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
    input.remove();
    return copied;
  }
}

/* Keeps keyboard focus inside an open dialog and closes it on Escape. */
export function trapDialogKeys(event, dialog, close) {
  if (!dialog || dialog.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [...dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(node => node.getClientRects().length);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
}

/* CSV/formula-injection defence. Spreadsheet apps execute a cell that starts
   with = + - @ (or a tab / carriage return that some apps strip first). Several
   exported fields are written by OTHER people — a transfer memo is chosen by
   the sender, names by the member — so every cell is neutralised by prefixing
   an apostrophe, which spreadsheets display as plain text. */
export function csvSafeCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function downloadCsv(filename, columns, rows) {
  const csv = [columns, ...rows]
    .map(row => row.map(value => `"${csvSafeCell(value).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers (Safari).
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}
