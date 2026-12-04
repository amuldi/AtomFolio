import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichPortfolioItemsWithLiveKnowledge } from '../src/lib/securityKnowledge.js';

test('live lookup never searches non-name CSV values such as the valuation date', async (t) => {
  const requested = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requested.push(decodeURIComponent(String(url)));
    return { ok: true, json: async () => ({}) };
  });

  await enrichPortfolioItemsWithLiveKnowledge([
    {
      label: 'Zzqx Holdings',
      name: 'Zzqx Holdings',
      code: 'ZZQX',
      ticker: 'ZZQX',
      fields: [{ label: '평가일', value: '2026-06-30' }],
    },
  ]);

  assert.ok(requested.length > 0);
  assert.ok(requested.every((url) => !url.includes('2026-06-30')));
});
