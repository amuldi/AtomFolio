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

// Answers like Wikidata and Yahoo do for one security: `hit` is what name search returns.
function mockLookups(t, { hit, quotes = [] }) {
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(String(input));
    let body = {};
    if (url.searchParams.get('action') === 'wbsearchentities') {
      body = { search: [hit] };
    } else if (url.searchParams.get('props') === 'labels|descriptions|claims') {
      body = {
        entities: {
          [hit.id]: { labels: { ko: { value: hit.label } }, descriptions: { ko: { value: hit.description } }, claims: {} },
        },
      };
    } else if (url.pathname.endsWith('/finance/search')) {
      body = { quotes };
    }
    return { ok: true, json: async () => body };
  });
}

const holding = (code, name, extra = {}) => ({ label: name, name, code, ticker: code, fields: [{ label: '종목명', value: name }], ...extra });

test('a story or a town that shares a company name is not accepted as the security', async (t) => {
  mockLookups(t, {
    hit: { id: 'Q1', label: 'Qzoracle', description: '그레그 이건의 단편 소설' },
    quotes: [{ symbol: 'QZOR', longname: 'Qzoracle Corporation', quoteType: 'EQUITY', exchDisp: 'NYSE', score: 100 }],
  });

  const [result] = await enrichPortfolioItemsWithLiveKnowledge([holding('QZOR', 'Qzoracle')]);

  assert.equal(result.name, 'Qzoracle');
  assert.equal(result.region, '미국');
  assert.equal(result.metadataSource, 'yahoo');
});

test('an unrelated search result is not accepted just for being a stock', async (t) => {
  mockLookups(t, {
    hit: { id: 'Q2', label: 'Qzgap', description: 'commune in Hautes-Alpes, France' },
    quotes: [{ symbol: 'OTHER', longname: 'Unrelated Industries', quoteType: 'EQUITY', score: 90000 }],
  });
  const item = holding('QZGP', 'Qzgap');

  const [result] = await enrichPortfolioItemsWithLiveKnowledge([item]);

  assert.equal(result, item);
});

test('a lookup keeps the name the file used and each row’s own classification', async (t) => {
  mockLookups(t, { hit: { id: 'Q3', label: '크즈 주식회사', description: '미국의 기업' } });
  const rows = [
    holding('QZCO', 'Qzco', { region: '일본', metadataSourceByField: { region: 'provided' } }),
    holding('QZCO', 'Qzco second'),
    holding('QZCO', 'QZCO'),
  ];

  const result = await enrichPortfolioItemsWithLiveKnowledge(rows);

  assert.deepEqual(result.map((item) => item.name), ['Qzco', 'Qzco second', '크즈 주식회사']);
  assert.equal(result[0].region, '일본');
});
