import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOmni, parseOmniInput, canonicalOmniInput } from '../../assets/js/economy/wallet-core.js';
import { INITIAL_SUPPLY_OMNI, OMNI_SUBUNITS_PER_COIN } from '../src/server/economy/constants.mjs';

const MAX_SUPPLY_OMNI = INITIAL_SUPPLY_OMNI;
const MAX_SUPPLY_UNITS = INITIAL_SUPPLY_OMNI * OMNI_SUBUNITS_PER_COIN;

test('the initial 10,000-Omni supply formats in whole Omni, never raw subunits', () => {
  assert.equal(formatOmni(MAX_SUPPLY_UNITS), '10,000');
  assert.equal(formatOmni(OMNI_SUBUNITS_PER_COIN), '1');
  assert.equal(formatOmni(1), '0.001');
  assert.equal(MAX_SUPPLY_OMNI, 10000);
});

test('amount input parses the full supply and rejects finer than 0.001 Omni', () => {
  assert.equal(parseOmniInput(String(MAX_SUPPLY_OMNI)), MAX_SUPPLY_UNITS);
  assert.equal(canonicalOmniInput('10000.000'), String(MAX_SUPPLY_OMNI));
  for (const bad of ['0', '0.000', '1.0001', '01', '1,000', '1e3', '-1', '']) {
    assert.equal(parseOmniInput(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test('canonical submission strings round-trip through the parser', () => {
  for (const [text, subunits] of [['0.001', 1], ['0.01', 10], ['0.1', 100], ['1.234', 1234], ['9999.999', 9999999]]) {
    assert.equal(parseOmniInput(text), subunits);
    assert.equal(canonicalOmniInput(text), text);
  }
});
