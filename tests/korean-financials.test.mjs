import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchKoreanFinancials } from '../server/dartFilings.mjs';

const account = (fs_div, account_nm, thstrm_amount) => ({ fs_div, account_nm, thstrm_amount, rcept_no: '20260310000001' });

test('a Korean listing gets its consolidated annual accounts from DART', async (t) => {
  const key = process.env.DART_API_KEY;
  process.env.DART_API_KEY = 'test-key';
  t.after(() => {
    if (key === undefined) delete process.env.DART_API_KEY;
    else process.env.DART_API_KEY = key;
  });
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({
      status: '000',
      list: [
        account('CFS', '매출액', '300,870,903,000,000'),
        account('OFS', '매출액', '1'),
        account('CFS', '영업이익', '32,725,961,000,000'),
        account('CFS', '자본총계', ''),
      ],
    }),
  }));

  const result = await fetchKoreanFinancials('005930.KS');

  assert.equal(result.status, 'ok');
  assert.deepEqual(
    result.sections[0].metrics.map((metric) => [metric.key, metric.displayValue]),
    [['revenue', '₩300.9조'], ['operatingIncome', '₩32.7조']],
  );
});

test('a foreign ticker is not looked up in DART', async () => {
  assert.equal(await fetchKoreanFinancials('AAPL'), null);
});
