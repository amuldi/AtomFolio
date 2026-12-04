import test from 'node:test';
import assert from 'node:assert/strict';
import { createPortfolioAnalyticsSummary, resolveHoldingPosition } from '../src/lib/portfolioAnalyticsSummary.js';

const holding = (extra = {}) => ({
  ticker: 'NVDA',
  currency: 'USD',
  fields: [
    { label: '평가일', value: '2026-11-14' },
    { label: '매수가', value: '118' },
    { label: '보유수량', value: '40' },
    { label: '평가금액', value: '6900.64' },
    { label: '현재가', value: '$150.57' },
    { label: '통화', value: 'USD' },
  ],
  ...extra,
});

test('a live quote replaces the uploaded valuation', () => {
  const position = resolveHoldingPosition(holding({ latestPrice: 150.57 }), { baseCurrency: 'USD' });
  assert.ok(Math.abs(position.marketValue - 6022.8) < 0.001);
  assert.ok(Math.abs(position.returnRate - 27.6017) < 0.001);
});

test('without a live quote the uploaded valuation stands', () => {
  assert.equal(resolveHoldingPosition(holding(), { baseCurrency: 'USD' }).marketValue, 6900.64);
});

test('dated history keeps the recorded value even when the row carries a live quote', () => {
  const row = holding({ latestPrice: 150.57 });
  const summary = createPortfolioAnalyticsSummary([row], [row], { baseCurrency: 'USD' });
  assert.ok(Math.abs(summary.profitFlow.at(-1).profitAmount - 2180.64) < 0.001);
});
