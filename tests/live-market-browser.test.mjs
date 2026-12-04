import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchLiveMarketData } from '../src/lib/liveMarketData.js';

async function withBrowser(respond, run) {
  const previous = { window: globalThis.window, fetch: globalThis.fetch };
  const calls = [];
  globalThis.window = { location: { origin: 'http://localhost' }, setTimeout, clearTimeout };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return respond();
  };
  try {
    await run(calls);
  } finally {
    globalThis.window = previous.window;
    globalThis.fetch = previous.fetch;
  }
}

test('repeat lookups of a ticker share one request even when the name differs', async () => {
  await withBrowser(
    () => new Response(JSON.stringify({ symbol: 'ZZA', latestPrice: 1 }), { status: 200 }),
    async (calls) => {
      const [first, second] = await Promise.all([
        fetchLiveMarketData({ ticker: 'ZZA', name: 'Alpha' }),
        fetchLiveMarketData({ ticker: 'zza', name: 'Alpha Inc.' }),
      ]);
      await fetchLiveMarketData({ ticker: 'ZZA' });
      assert.equal(calls.length, 1);
      assert.deepEqual(first, second);
    },
  );
});

test('a rate-limited API fails fast instead of trying the direct providers, and is not cached', async () => {
  await withBrowser(
    () => new Response('{}', { status: 429 }),
    async (calls) => {
      await assert.rejects(fetchLiveMarketData({ ticker: 'ZZB' }), /429/);
      await assert.rejects(fetchLiveMarketData({ ticker: 'ZZB' }), /429/);
      assert.equal(calls.length, 2);
      assert.ok(calls.every((url) => url.includes('/api/market/live')));
    },
  );
});
