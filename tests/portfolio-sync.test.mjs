import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collapsePortfolioItemsForDisplay } from '../src/lib/portfolioIngestionCore.js';
import {
  applyQuotesToEntry,
  selectChangedEntries,
  selectLatestRowPerHolding,
} from '../src/lib/portfolioSync.js';

const identityKey = (item) => String(item?.ticker ?? item?.label ?? '').toUpperCase();
const deps = { keyOf: identityKey, applyQuote: (item, quote) => ({ ...item, latestPrice: quote.latestPrice }) };
const quotes = (...tickers) => new Map(tickers.map((ticker) => [ticker, { latestPrice: 123 }]));

function row(ticker, date, price, id) {
  return {
    id: id ?? `${ticker}-${date}`,
    label: ticker,
    ticker,
    code: ticker,
    fields: [
      { label: '종목명', value: ticker },
      { label: '종목 티커', value: ticker },
      { label: '날짜', value: date },
      { label: '보유수량', value: '1' },
      { label: '매수가', value: '100' },
      { label: '현재가', value: String(price) },
    ],
  };
}

// The shape that lost four holdings in production: 10 holdings, two daily snapshots plus one
// duplicated row, so the timeline (21 rows) is longer than the 20-row refresh seed.
const TICKERS = ['QQQ', 'NVDA', 'AAPL', 'AMZN', 'META', 'QQQI', 'BA', 'SAD', 'ASD', 'ADBE'];
function nasdaqLikeEntry() {
  // Same order as the production data: the duplicated QQQI row sits right after the first one.
  const firstDay = TICKERS.flatMap((ticker) =>
    ticker === 'QQQI'
      ? [row(ticker, '2026-11-12', 100), row(ticker, '2026-11-12', 100, 'QQQI-dup')]
      : [row(ticker, '2026-11-12', 100)],
  );
  const timelineItems = [...firstDay, ...TICKERS.map((ticker) => row(ticker, '2026-11-13', 101))];
  return {
    id: 'nasdaq',
    fileName: '나스닥',
    timelineItems,
    items: collapsePortfolioItemsForDisplay(timelineItems),
  };
}

const enrich = (rows) => rows.map((r) => ({ ...r, marketPrice: '$123.00', latestPrice: 123 }));
const holdingSet = (items) => new Set(items.map(identityKey));

test('quotes reach every holding they name and never touch the recorded history', () => {
  const entry = nasdaqLikeEntry();
  const historyBefore = JSON.stringify(entry.timelineItems);
  const next = applyQuotesToEntry(entry, quotes(...TICKERS), deps);

  assert.deepEqual(holdingSet(next.items), holdingSet(entry.items));
  assert.ok(next.items.every((item) => item.latestPrice === 123));
  assert.equal(next.timelineItems, entry.timelineItems);
  assert.equal(JSON.stringify(next.timelineItems), historyBefore);
});

test('quotes still apply when the holdings changed while the request was in flight', () => {
  const entry = nasdaqLikeEntry();
  const edited = { ...entry, items: entry.items.map((item) => ({ ...item, sector: '기술' })) };
  const next = applyQuotesToEntry(edited, quotes('QQQ'), deps);
  const qqq = next.items.find((item) => identityKey(item) === 'QQQ');

  assert.equal(qqq.latestPrice, 123);
  assert.equal(qqq.sector, '기술');
});

test('refresh seeds use the latest row of each holding, not the oldest rows', () => {
  const entry = nasdaqLikeEntry();
  const seed = selectLatestRowPerHolding(entry.timelineItems, identityKey, 20);

  assert.equal(seed.length, 10);
  assert.ok(seed.every((r) => r.fields.find((f) => f.label === '날짜').value === '2026-11-13'));
  assert.equal(selectLatestRowPerHolding(entry.timelineItems, identityKey, 3).length, 3);
});

test('autosave only sends entries that differ from the last server copy', () => {
  const a = { id: 'a', items: [1] };
  const b = { id: 'b', items: [2] };
  const synced = new Map([['ws|a', JSON.stringify(a)]]);

  const changed = selectChangedEntries([a, b], synced, 'ws');
  assert.deepEqual(
    changed.map((c) => c.entry.id),
    ['b'],
  );
  assert.equal(selectChangedEntries([a], synced, 'other-ws').length, 1);
});


test('autosave only sends entries that differ from the last server copy', () => {
  const a = { id: 'a', items: [1] };
  const b = { id: 'b', items: [2] };
  const synced = new Map([['ws|a', JSON.stringify(a)]]);

  const changed = selectChangedEntries([a, b], synced, 'ws');
  assert.deepEqual(
    changed.map((c) => c.entry.id),
    ['b'],
  );
  assert.equal(selectChangedEntries([a], synced, 'other-ws').length, 1);
});

// Display items carry live prices the timeline rows never had (observed after a reload).
function pricedItemsEntry() {
  const entry = nasdaqLikeEntry();
  return { ...entry, items: enrich(entry.items) };
}

test('a refresh where every quote failed leaves stored live prices alone', () => {
  const entry = pricedItemsEntry();
  assert.equal(applyQuotesToEntry(entry, new Map(), deps), entry);
});

test('a partly failed refresh keeps the previous price of the holdings that failed', () => {
  const entry = pricedItemsEntry();
  const next = applyQuotesToEntry(entry, new Map([['NVDA', { latestPrice: 200 }]]), deps);
  const price = (ticker) => next.items.find((item) => identityKey(item) === ticker).latestPrice;

  assert.equal(price('NVDA'), 200);
  assert.equal(price('AAPL'), 123);
  assert.equal(next.items.length, entry.items.length);
});
