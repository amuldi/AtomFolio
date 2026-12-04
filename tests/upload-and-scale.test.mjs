import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parsePortfolioTextDetailed } from '../src/lib/portfolioIngestionCore.js';
import { generateAtomLayout, MAX_ATOM_NODES } from '../src/utils/scene.js';

test('plain sentences in a headerless text file do not become holdings', () => {
  assert.deepEqual(parsePortfolioTextDetailed('hello world\nthis is not a portfolio').items, []);
});

test('headerless ticker and name lists are still accepted', () => {
  assert.equal(parsePortfolioTextDetailed('AAPL\nMSFT').items.length, 2);
  assert.equal(parsePortfolioTextDetailed('삼성전자\n애플').items.length, 2);
  assert.equal(parsePortfolioTextDetailed('Bank of America\nAAPL').items.length, 2);
});

test('a very large portfolio draws only the largest holdings, with shares of the whole', () => {
  const code = (i) => `Z${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`;
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: `row-${i}`,
    label: code(i),
    ticker: code(i),
    name: `${code(i)} Holdings Inc.`,
    weight: i + 1,
  }));
  const atoms = generateAtomLayout(items, { weightFor: (item) => item.weight });
  const total = (500 * 501) / 2;

  assert.equal(atoms.length, MAX_ATOM_NODES);
  assert.ok(atoms.some((atom) => atom.sourceItemId === 'row-499'));
  assert.ok(!atoms.some((atom) => atom.sourceItemId === 'row-0'));
  const largest = atoms.find((atom) => atom.sourceItemId === 'row-499');
  assert.ok(Math.abs(largest.weightShare - 500 / total) < 1e-9);
});
