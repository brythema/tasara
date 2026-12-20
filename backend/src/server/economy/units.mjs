import { OMNI_SUBUNITS_PER_COIN } from './constants.mjs';

/* Plain Omni decimal for audit text (no separators, trailing zeros trimmed). Display only. */
export function formatOmniAmount(subunits) {
  const value = Number(subunits);
  if (!Number.isSafeInteger(value) || value < 0) return '0';
  const whole = Math.floor(value / OMNI_SUBUNITS_PER_COIN);
  const fraction = String(value % OMNI_SUBUNITS_PER_COIN)
    .padStart(String(OMNI_SUBUNITS_PER_COIN).length - 1, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/* Reads a stored amount, refusing anything that is not a non-negative whole number of subunits. */
export function storedUnits(value) {
  const amount = Number(value ?? 0);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error('Stored Omni amount is not a non-negative safe integer.');
  }
  return amount;
}
