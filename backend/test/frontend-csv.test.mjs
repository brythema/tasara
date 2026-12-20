import test from 'node:test';
import assert from 'node:assert/strict';
import { csvSafeCell } from '../../assets/js/economy/wallet-core.js';

test('CSV cells that a spreadsheet would execute are neutralised', () => {
  for (const hostile of ['=HYPERLINK("http://evil","x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1+1', '\r=1+1']) {
    assert.equal(csvSafeCell(hostile), `'${hostile}`, `should neutralise ${JSON.stringify(hostile)}`);
  }
});

test('ordinary cells, numbers and empty values pass through unchanged', () => {
  assert.equal(csvSafeCell('Invoice 12'), 'Invoice 12');
  assert.equal(csvSafeCell(12.5), '12.5');
  assert.equal(csvSafeCell(0), '0');
  assert.equal(csvSafeCell(null), '');
  assert.equal(csvSafeCell(undefined), '');
  assert.equal(csvSafeCell('a=b'), 'a=b');
});
