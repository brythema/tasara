import { randomInt } from 'node:crypto';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ALPHANUMERIC = `${LETTERS}23456789`;
export const ACCOUNT_CODE_LENGTH = 8;

export function createAccountCode() {
  let code = LETTERS[randomInt(LETTERS.length)];
  for (let index = 1; index < ACCOUNT_CODE_LENGTH; index += 1) {
    code += ALPHANUMERIC[randomInt(ALPHANUMERIC.length)];
  }
  return code;
}

export function isAccountCode(value) {
  return typeof value === 'string' && /^[A-Z][A-Z0-9]{7}$/.test(value);
}
