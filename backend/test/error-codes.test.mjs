import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../src/server/economy/errors.mjs';

/* An error code that is not registered in errors.mjs silently becomes HTTP 500,
   whichever helper threw it (errors.forbidden(..., 'NEW_CODE') → 500, not 403).
   That turns expected business refusals into "server errors" in logs, alerts and
   retry logic. This scan fails when any code used at a call site lands in a
   different HTTP bucket than the helper that raises it promises. */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/* Codes deliberately mapped to a different bucket than their helper (documented in errors.mjs). */
const INTENTIONAL = { NON_REVERSIBLE_TRANSACTION: 400 };
const EXPECTED = { validation: 400, unauthenticated: 401, forbidden: 403, notFound: 404, conflict: 409, rateLimited: 429 };

function sourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'test', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.m?js$/.test(entry.name)) out.push(full);
  }
  return out;
}

/* Returns the string literals inside the call whose opening parenthesis is at `start`
   (quote- and nesting-aware, so punctuation inside messages cannot end the scan early). */
function literalsInCall(text, start) {
  const literals = [];
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (char === "'" || char === '"' || char === '`') {
      let end = i + 1;
      while (end < text.length && text[end] !== char) end += text[end] === '\\' ? 2 : 1;
      literals.push(text.slice(i + 1, end));
      i = end;
    } else if (char === '(') depth += 1;
    else if (char === ')' && --depth === 0) break;
  }
  return literals;
}

test('every error code raised through an errors.* helper maps to that helper\'s HTTP status', () => {
  const problems = [];
  let checked = 0;
  for (const dir of ['api', 'backend/src']) {
    for (const file of sourceFiles(path.join(root, dir))) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/errors\.(validation|unauthenticated|forbidden|notFound|conflict|rateLimited)\(/g)) {
        const codes = literalsInCall(text, match.index + match[0].length - 1).filter(literal => /^[A-Z][A-Z_]{3,}$/.test(literal));
        for (const code of codes) {
          checked += 1;
          const status = new AppError(code, 'x').status;
          if (status !== EXPECTED[match[1]] && INTENTIONAL[code] !== status) {
            problems.push(`${path.relative(root, file)}: errors.${match[1]}(…'${code}') resolves to HTTP ${status}, expected ${EXPECTED[match[1]]}`);
          }
        }
      }
    }
  }
  assert.ok(checked > 20, 'scan should find the codes in use');
  assert.deepEqual(problems, []);
});

test('legal / profile / account-status gates answer 403, not 500', () => {
  for (const code of ['LEGAL_ACCEPTANCE_REQUIRED', 'PROFILE_REQUIRED', 'ACCOUNT_BLOCKED']) {
    assert.equal(new AppError(code, 'x').status, 403);
  }
});
