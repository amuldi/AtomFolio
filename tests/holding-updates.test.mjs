import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyHoldingEdit,
  applyLiveQuoteFields,
  carryOverLiveQuotes,
  findEditedRowIndex,
  mergeSecurityMetadataItems,
  removeHoldingRows,
  repairMismatchedProfileRow,
  repairQuoteOverwrittenRow,
  toRecordedSnapshot,
} from '../src/lib/holdingUpdates.js';
import { createPortfolioHeatmap } from '../src/lib/portfolioHeatmap.js';
import { readRecordedReturnRate, resolveHoldingPosition } from '../src/lib/portfolioAnalyticsSummary.js';
import { buildGroupedHoldingItems } from '../src/utils/holdings.js';

const field = (item, label) => item.fields.find((candidate) => candidate.label === label)?.value;
const keyOf = (item) => String(item?.code ?? '').toUpperCase();

function row(date, value, rate, extra = {}) {
  return {
    id: `AAPL-${date}`,
    code: 'AAPL',
    ticker: 'AAPL',
    label: 'Apple',
    name: 'Apple',
    detail: rate,
    fields: [
      { label: '평가일', value: date },
      { label: '종목명', value: 'Apple' },
      { label: '종목코드', value: 'AAPL' },
      { label: '매수가', value: '195' },
      { label: '보유수량', value: '18' },
      { label: '평가금액', value },
      { label: '수익률', value: rate },
      { label: '통화', value: 'USD' },
    ],
    ...extra,
  };
}

const quote = { symbol: 'AAPL', name: 'Apple Inc.', latestPrice: 345.87, currency: 'USD', change: -0.98, changePercent: -0.283, source: 'test' };

test('a live quote keeps the recorded return column next to the day change', () => {
  const next = applyLiveQuoteFields(row('2026-11-14', '4155.84', '18.4%'), quote);

  assert.equal(field(next, '수익률'), '18.4%');
  assert.equal(field(next, '전일 대비율'), '-0.283%');
  assert.equal(readRecordedReturnRate(next), 18.4);
  // identity columns are still replaced by alias
  assert.equal(field(next, '종목코드'), undefined);
  assert.equal(field(next, '종목 티커'), 'AAPL');
});

test("a CSV's own 등락률 column is not overwritten by a quote", () => {
  const item = row('2026-11-14', '4155.84', '18.4%');
  item.fields.push({ label: '등락률', value: '1.1%' });

  assert.equal(field(applyLiveQuoteFields(item, quote), '등락률'), '1.1%');
});

test('profile data never copies one date’s amounts onto another', () => {
  const history = [row('2026-06-30', '3869.42', '10.24%'), row('2026-11-14', '4155.84', '18.4%')];
  const looked = history.map((item) => ({ ...item, region: '미국', fields: [...item.fields, { label: '투자 지역', value: '미국' }] }));
  const merged = mergeSecurityMetadataItems(history, looked, history, keyOf);

  assert.deepEqual(merged.map((item) => field(item, '평가일')), ['2026-06-30', '2026-11-14']);
  assert.deepEqual(merged.map((item) => field(item, '평가금액')), ['3869.42', '4155.84']);
  assert.deepEqual(merged.map((item) => item.detail), ['10.24%', '18.4%']);
  assert.ok(merged.every((item) => item.region === '미국' && field(item, '투자 지역') === '미국'));
});

test('profile data does not rename a holding or replace what the file said', () => {
  const item = row('2026-11-14', '4155.84', '18.4%', { region: '미국', metadataSourceByField: { region: 'provided' } });
  const looked = { ...item, name: '예언자', label: '예언자', region: '한국', sector: '기술' };
  const [merged] = mergeSecurityMetadataItems([item], [looked], [item], keyOf);

  assert.equal(merged.name, 'Apple');
  assert.equal(merged.label, 'Apple');
  assert.equal(merged.region, '미국');
  assert.equal(merged.sector, '기술');
});

test('profile data fills a name that is only the ticker', () => {
  const item = { code: 'AAPL', name: 'AAPL', label: 'AAPL', fields: [] };
  const [merged] = mergeSecurityMetadataItems([item], [{ ...item, name: 'Apple Inc.' }], [item], keyOf);

  assert.equal(merged.name, 'Apple Inc.');
});

test('a row damaged by the old refresh gets its recorded return back', () => {
  const damaged = row('2026-06-30', '3869.42', '+77.4%', {
    latestPrice: 345.87,
    marketSource: 'test',
    metadataSourceByField: { marketPrice: 'live-market' },
  });
  damaged.fields = damaged.fields
    .map((f) => (f.label === '수익률' ? { label: '등락률', value: '-0.283%' } : f))
    .concat({ label: '현재가', value: '$345.87' });

  const repaired = repairQuoteOverwrittenRow(damaged);

  assert.equal(field(repaired, '수익률'), '+10.24%');
  assert.equal(repaired.detail, '+10.24%');
  assert.equal(field(repaired, '등락률'), undefined);
  assert.equal(field(repaired, '현재가'), undefined);
  assert.equal(repaired.latestPrice, undefined);
  assert.equal(repairQuoteOverwrittenRow(repaired), repaired);
});

test('rows that were never damaged are left exactly as they are', () => {
  const plain = row('2026-06-30', '3869.42', '10.24%');
  const priced = applyLiveQuoteFields(plain, quote);

  assert.equal(repairQuoteOverwrittenRow(plain), plain);
  assert.equal(repairQuoteOverwrittenRow(priced), priced);
});

test('a daily snapshot records the quoted value as ordinary history', () => {
  const current = { ...applyLiveQuoteFields(row('2026-11-14', '4155.84', '18.4%'), quote), detail: '+77.4%' };
  const snapshot = toRecordedSnapshot(current);

  assert.equal(field(snapshot, '평가금액'), '6225.66');
  assert.equal(field(snapshot, '수익률'), '+77.4%');
  assert.equal(field(snapshot, '전일 대비율'), undefined);
  assert.equal(snapshot.latestPrice, undefined);
  assert.equal(snapshot.currency, 'USD');
});

test('rebuilding holdings from history keeps the quote already fetched', () => {
  const current = applyLiveQuoteFields(row('2026-11-14', '4155.84', '18.4%'), quote);
  const [next] = carryOverLiveQuotes([row('2026-11-14', '4155.84', '18.4%')], [current], keyOf);

  assert.equal(next.latestPrice, 345.87);
  assert.equal(next.name, 'Apple Inc.');
  assert.equal(field(next, '종목명'), 'Apple Inc.');
  assert.ok(Math.abs(resolveHoldingPosition(next, { baseCurrency: 'USD' }).marketValue - 6225.66) < 0.001);
});

test('the holding list shows the current holding while keeping history row ids', () => {
  const history = [row('2026-06-30', '3869.42', '10.24%'), row('2026-11-14', '4155.84', '18.4%')];
  const current = { ...applyLiveQuoteFields(history[1], quote), detail: '+77.4%' };
  const [shown] = buildGroupedHoldingItems(history, [current]);

  assert.equal(shown.detail, '+77.4%');
  assert.equal(shown.latestPrice, 345.87);
  assert.equal(shown.groupedRowCount, 2);
  assert.deepEqual(shown.groupedSourceItemIds, ['AAPL-2026-06-30', 'AAPL-2026-11-14']);
});

test('a day’s return is weighted by what each holding cost', () => {
  const day = (rate, cost) => ({
    cost,
    fields: [
      { label: '날짜', value: '2026-11-14' },
      { label: '수익률', value: rate },
    ],
  });
  const heatmap = createPortfolioHeatmap([day('10%', 900), day('50%', 100)], {
    today: new Date(2026, 10, 14),
    weightOf: (item) => item.cost,
  });
  const cell = heatmap.cells.find((candidate) => candidate.hasData);

  assert.ok(Math.abs(cell.value - 14) < 1e-9);
});

test('a day with an unknown cost falls back to a plain average', () => {
  const day = (rate, cost) => ({
    cost,
    fields: [
      { label: '날짜', value: '2026-11-14' },
      { label: '수익률', value: rate },
    ],
  });
  const heatmap = createPortfolioHeatmap([day('10%', 900), day('50%', null)], {
    today: new Date(2026, 10, 14),
    weightOf: (item) => item.cost,
  });

  assert.equal(heatmap.cells.find((candidate) => candidate.hasData).value, 30);
});

// What the edit form hands over: canonical labels, the edited row's own date, no valuation.
function formRow({ ticker = 'AAPL', name = 'Apple', buy = '195', shares = '18', rate = '+18.4%' } = {}) {
  return {
    id: 'AAPL-2026-11-14',
    code: ticker,
    ticker,
    stockName: name,
    label: name,
    name,
    detail: rate,
    fields: [
      { label: '종목명', value: name },
      { label: '종목 티커', value: ticker },
      { label: '날짜', value: '2026-11-14' },
      { label: '매수가', value: buy },
      { label: '보유수량', value: shares },
      { label: '수익률', value: rate },
    ],
  };
}

const twoDates = () => [row('2026-06-30', '3869.42', '10.24%'), row('2026-11-14', '4155.84', '18.4%')];

test('saving an edit without changes keeps the recorded valuation and older rows', () => {
  const rows = twoDates();
  const next = applyHoldingEdit(rows, 1, formRow());

  assert.equal(next[0], rows[0]);
  assert.equal(field(next[1], '평가금액'), '4155.84');
  assert.equal(field(next[1], '수익률'), '+18.4%');
  assert.equal(field(next[1], '통화'), 'USD');
});

test('changing the quantity scales the recorded valuation of the edited row only', () => {
  const next = applyHoldingEdit(twoDates(), 1, formRow({ shares: '36' }));

  assert.equal(field(next[1], '평가금액'), '8311.68');
  assert.equal(field(next[0], '평가금액'), '3869.42');
  assert.equal(field(next[0], '보유수량'), '18');
});

test('correcting the cost rebuilds the return for the same valuation', () => {
  const next = applyHoldingEdit(twoDates(), 1, formRow({ buy: '200' }));

  assert.equal(field(next[1], '수익률'), '+15.44%');
  assert.equal(next[1].detail, '+15.44%');
});

test('a corrected ticker follows the holding through its history', () => {
  const next = applyHoldingEdit(twoDates(), 1, formRow({ ticker: 'APLE', name: 'Apple Hospitality' }));

  assert.deepEqual(next.map((item) => item.ticker), ['APLE', 'APLE']);
  assert.equal(field(next[0], '종목 티커'), 'APLE');
  assert.equal(field(next[0], '종목코드'), undefined);
  assert.equal(field(next[0], '수익률'), '10.24%');
});

// Imported rows have no id. Two dates, two holdings, in the order a CSV lists them.
function importedRows() {
  const msft = (date) => ({ ...row(date, '3800', '3%'), code: 'MSFT', ticker: 'MSFT' });
  return [row('2026-06-30', '3869.42', '10.24%'), msft('2026-06-30'), row('2026-11-14', '4155.84', '18.4%'), msft('2026-11-14')].map(
    (item) => ({ ...item, id: undefined }),
  );
}

test('editing an imported holding targets its latest row, not its position in the list', () => {
  // MSFT is second in the on-screen list; row 1 of the history is its oldest row.
  assert.equal(findEditedRowIndex(importedRows(), { itemId: '', itemIndex: 1, itemIndexes: [1, 3] }), 3);
  assert.equal(findEditedRowIndex(importedRows(), { itemIndex: 0, itemIndexes: [0, 2] }), 2);
});

test('deleting a holding removes imported rows and daily snapshots alike', () => {
  const rows = importedRows();
  rows.push({ ...row('2026-11-15', '4200', '20%'), id: 'row:0:snapshot:2026-11-15' });
  const next = removeHoldingRows(rows, {
    itemId: 'row:0:snapshot:2026-11-15',
    itemIds: ['row:0:snapshot:2026-11-15'],
    itemIndex: 0,
    itemIndexes: [0, 2, 4],
  });

  assert.deepEqual(next.map((item) => item.code), ['MSFT', 'MSFT']);
});

test('a saved lookup that matched a story is removed and the name restored', () => {
  const bad = row('2026-06-30', '2260.66', '4.66%', {
    code: 'ORCL',
    ticker: 'ORCL',
    label: 'Oracle',
    name: '예언자',
    region: '한국',
    metadataSource: 'wikidata',
    metadataSourceByField: { region: 'wikidata' },
  });
  bad.fields.push({ label: '종목 설명', value: '그레그 이건의 단편 소설' }, { label: '투자 지역', value: '한국' });

  const repaired = repairMismatchedProfileRow(bad);

  assert.equal(repaired.name, 'Oracle');
  assert.equal(repaired.region, '');
  assert.equal(field(repaired, '종목 설명'), undefined);
  assert.equal(field(repaired, '투자 지역'), undefined);
  assert.equal(field(repaired, '평가금액'), '2260.66');
});

test('a lookup that found a company is left alone', () => {
  const good = row('2026-06-30', '3869.42', '10.24%', { metadataSource: 'wikidata' });
  good.fields.push({ label: '종목 설명', value: 'American company headquartered in a city in California' });

  assert.equal(repairMismatchedProfileRow(good), good);
});

test('moving a holding takes every dated row with it and keeps the other holdings', async () => {
  const { moveHoldingRows } = await import('../src/lib/holdingUpdates.js');
  const source = [
    { ticker: 'AAPL', label: 'Apple', recordedAt: '2026-10-31', accountName: 'A', fields: [{ label: '계좌명', value: 'A' }] },
    { ticker: 'AAPL', label: 'Apple', recordedAt: '2026-11-30', accountName: 'A', fields: [{ label: '계좌명', value: 'A' }] },
    { ticker: 'MSFT', label: 'Microsoft', recordedAt: '2026-11-30', accountName: 'A' },
  ];
  const target = [{ ticker: 'TSLA', label: 'Tesla', recordedAt: '2026-11-30', accountName: 'B' }];

  const result = moveHoldingRows(source, target, { itemIndexes: [0, 1] }, 'B');

  assert.equal(result.movedCount, 2);
  assert.deepEqual(result.sourceRows.map((row) => row.ticker), ['MSFT']);
  assert.deepEqual(result.targetRows.map((row) => row.ticker), ['TSLA', 'AAPL', 'AAPL']);
  assert.deepEqual(result.targetRows.slice(1).map((row) => row.recordedAt), ['2026-10-31', '2026-11-30']);
  assert.ok(result.targetRows.slice(1).every((row) => row.accountName === 'B' && row.fields[0].value === 'B'));
});

test('moving does not duplicate a holding already recorded on the same date in the target', async () => {
  const { moveHoldingRows } = await import('../src/lib/holdingUpdates.js');
  const source = [{ id: 'x1', ticker: 'AAPL', recordedAt: '2026-11-30' }, { id: 'x2', ticker: 'AAPL', recordedAt: '2026-12-01' }];
  const target = [{ id: 'x2', ticker: 'AAPL', recordedAt: '2026-11-30' }];

  const result = moveHoldingRows(source, target, { itemIds: ['x1', 'x2'] }, '');

  assert.equal(result.sourceRows.length, 0);
  assert.equal(result.targetRows.length, 2);
  assert.equal(result.targetRows[1].recordedAt, '2026-12-01');
  assert.equal(result.targetRows[1].id, undefined);
});
