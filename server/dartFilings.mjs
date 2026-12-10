// Korean disclosures from OpenDART (https://opendart.fss.or.kr) for the 유명인 tab: who owns a
// listed company (largest shareholder and related parties, 5%+ blockholders) and what its
// executives and principal shareholders recently bought or sold.
//
// Needs DART_API_KEY; without it lookups throw DartNotConfiguredError and the UI says so.
// DART allows ~20,000 requests a day per key, so results are cached for an hour.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let corpsCache = null;
function corps() {
  // require(), not fs, so Vercel's file tracing ships the JSON with the function.
  corpsCache ??= require('../src/data/dartCorps.json');
  return corpsCache;
}

export class DartNotConfiguredError extends Error {
  constructor() {
    super('DART_API_KEY is not set; Korean disclosures need an OpenDART key.');
    this.code = 'dart-not-configured';
  }
}

const cache = new Map();
async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const value = await load();
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return value;
}

async function dartGet(endpoint, params) {
  const key = String(process.env.DART_API_KEY ?? '').trim();
  if (!key) throw new DartNotConfiguredError();
  const query = new URLSearchParams({ crtfc_key: key, ...params });
  const response = await fetch(`https://opendart.fss.or.kr/api/${endpoint}.json?${query}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`DART ${response.status}`);
  const data = await response.json();
  // 013 = "no data", which is an empty list rather than a failure.
  if (data.status === '013') return [];
  if (data.status !== '000') throw new Error(`DART ${data.status}: ${data.message}`);
  return data.list ?? [];
}

const toNumber = (value) => {
  const number = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(number) ? number : null;
};

const normalize = (value) => String(value ?? '').toLowerCase().replace(/[\s()㈜.,·-]/g, '');

export function searchKoreanCompanies(query, limit = 8) {
  const needle = normalize(query);
  if (needle.length < 1) return [];
  const rows = corps();
  const exact = [];
  const partial = [];
  for (const corp of rows) {
    const name = normalize(corp.n);
    if (name === needle || corp.s === needle) exact.push(corp);
    else if (name.includes(needle) || normalize(corp.e).includes(needle)) partial.push(corp);
    if (exact.length + partial.length > 200) break;
  }
  partial.sort((a, b) => a.n.length - b.n.length);
  return [...exact, ...partial].slice(0, limit).map((corp) => ({ corpCode: corp.c, name: corp.n, stockCode: corp.s }));
}

export function findKoreanCompany(corpCode) {
  const corp = corps().find((candidate) => candidate.c === String(corpCode));
  return corp ? { corpCode: corp.c, name: corp.n, stockCode: corp.s } : null;
}

const STATEMENT_ACCOUNTS = [
  { key: 'revenue', labelKo: '매출', labelEn: 'Revenue', names: ['매출액', '수익(매출액)', '영업수익'] },
  { key: 'operatingIncome', labelKo: '영업이익', labelEn: 'Operating Income', names: ['영업이익', '영업이익(손실)'] },
  { key: 'netIncome', labelKo: '순이익', labelEn: 'Net Income', names: ['당기순이익', '당기순이익(손실)'] },
  { key: 'assets', labelKo: '총자산', labelEn: 'Total Assets', names: ['자산총계'] },
  { key: 'liabilities', labelKo: '총부채', labelEn: 'Total Liabilities', names: ['부채총계'] },
  { key: 'equity', labelKo: '자본총계', labelEn: 'Total Equity', names: ['자본총계'] },
];

function formatWon(value, language = 'ko') {
  const size = Math.abs(value);
  if (language === 'en') {
    if (size >= 1e12) return `₩${(value / 1e12).toLocaleString('en-US', { maximumFractionDigits: 1 })}T`;
    if (size >= 1e9) return `₩${(value / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 })}B`;
    if (size >= 1e6) return `₩${(value / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`;
    return `₩${value.toLocaleString('en-US')}`;
  }
  if (size >= 1e12) return `₩${(value / 1e12).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조`;
  if (size >= 1e8) return `₩${Math.round(value / 1e8).toLocaleString('ko-KR')}억`;
  return `₩${value.toLocaleString('ko-KR')}`;
}

// Key accounts of the latest annual report, in the shape the company financials card reads.
// `symbol` is a listing code such as 005930 or 005930.KS; anything else returns null.
export async function fetchKoreanFinancials(symbol, { language = 'ko' } = {}) {
  const lang = language === 'en' ? 'en' : 'ko';
  const stockCode = String(symbol ?? '').trim().toUpperCase().match(/^(\d[0-9A-Z]{5})(\.(KS|KQ))?$/)?.[1];
  const corp = stockCode ? corps().find((candidate) => candidate.s === stockCode) : null;
  if (!corp) return null;

  return cached(`dart-financials:${corp.c}:${lang}`, 60 * 60_000, async () => {
    const thisYear = new Date().getFullYear();
    for (const year of [thisYear - 1, thisYear - 2]) {
      const rows = await dartGet('fnlttSinglAcnt', { corp_code: corp.c, bsns_year: String(year), reprt_code: '11011' });
      if (!rows.length) continue;
      // Consolidated statements when the company files them.
      const basis = rows.some((row) => row.fs_div === 'CFS') ? 'CFS' : 'OFS';
      const sourceUrl = `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${rows[0].rcept_no}`;
      const metrics = STATEMENT_ACCOUNTS.flatMap(({ key, labelKo, labelEn, names }) => {
        const row = rows.find((candidate) => candidate.fs_div === basis && names.includes(String(candidate.account_nm).trim()));
        const value = toNumber(row?.thstrm_amount || NaN);
        if (value === null) return [];
        return [{
          key,
          label: lang === 'en' ? labelEn : labelKo,
          value,
          displayValue: formatWon(value, lang),
          currency: 'KRW',
          unit: 'KRW',
          period: lang === 'en' ? `${year} Annual Report` : `${year} 사업보고서`,
          periodEnd: `${year}-12-31`,
          filedAt: '',
          source: 'DART',
          sourceUrl,
        }];
      });
      if (!metrics.length) continue;
      return {
        symbol: String(symbol).trim().toUpperCase(),
        name: lang === 'en' && corp.e ? corp.e : corp.n,
        updatedAt: Date.now(),
        status: 'ok',
        source: 'DART',
        sourceUrls: [{ label: 'DART', url: sourceUrl }],
        sections: [{
          key: 'dart-statements',
          title:
            lang === 'en'
              ? basis === 'CFS'
                ? 'Latest Filings (Consolidated)'
                : 'Latest Filings (Separate)'
              : basis === 'CFS'
                ? '최근 공시 재무 (연결)'
                : '최근 공시 재무 (별도)',
          source: 'DART',
          metrics,
        }],
        warnings: [],
      };
    }
    return null;
  });
}

// Largest shareholder and related parties from the latest annual report, as the share of common
// stock each holds. Weights are the actual stake (they do not sum to 1).
async function fetchOwners(corpCode) {
  const thisYear = new Date().getFullYear();
  for (const year of [thisYear - 1, thisYear - 2]) {
    const rows = await dartGet('hyslrSttus', { corp_code: corpCode, bsns_year: String(year), reprt_code: '11011' });
    if (!rows.length) continue;
    const byName = new Map();
    for (const row of rows) {
      const rate = toNumber(row.trmend_posesn_stock_qota_rt);
      const shares = toNumber(row.trmend_posesn_stock_co);
      // DART appends a subtotal row named "계" per class; it is not an owner.
      if (!row.nm || /^(계|합계|소계)$/.test(row.nm.trim()) || !(rate > 0)) continue;
      const entry = byName.get(row.nm) ?? { name: row.nm, relation: row.relate, shares: 0, rate: 0, sharesBefore: 0, kinds: [] };
      entry.shares += shares ?? 0;
      entry.sharesBefore += toNumber(row.bsis_posesn_stock_co) ?? 0;
      entry.rate += rate;
      entry.kinds.push(row.stock_knd);
      if (/최대주주 본인/.test(row.relate)) entry.relation = row.relate;
      byName.set(row.nm, entry);
    }
    const owners = [...byName.values()].sort((a, b) => b.rate - a.rate);
    return { year, settled: rows[0].stlm_dt, receipt: rows[0].rcept_no, owners };
  }
  return { year: null, settled: null, receipt: null, owners: [] };
}

async function fetchBlockholders(corpCode) {
  const rows = await dartGet('majorstock', { corp_code: corpCode });
  // Newest report per holder.
  const latest = new Map();
  for (const row of rows.sort((a, b) => String(b.rcept_dt).localeCompare(String(a.rcept_dt)))) {
    if (!latest.has(row.repror)) latest.set(row.repror, row);
  }
  return [...latest.values()].slice(0, 12).map((row) => ({
    name: row.repror,
    date: row.rcept_dt,
    shares: toNumber(row.stkqy),
    sharesChange: toNumber(row.stkqy_irds),
    rate: toNumber(row.stkrt),
    rateChange: toNumber(row.stkrt_irds),
    reason: String(row.report_resn ?? '').split('\n')[0].replace(/^-\s*/, ''),
    receipt: row.rcept_no,
  }));
}

async function fetchExecutiveTrades(corpCode) {
  const rows = await dartGet('elestock', { corp_code: corpCode });
  return rows
    .sort((a, b) => String(b.rcept_dt).localeCompare(String(a.rcept_dt)) || b.rcept_no.localeCompare(a.rcept_no))
    .map((row) => ({
      name: row.repror,
      title: row.isu_exctv_ofcps && row.isu_exctv_ofcps !== '-' ? row.isu_exctv_ofcps : row.isu_main_shrholdr !== '-' ? row.isu_main_shrholdr : '',
      registered: row.isu_exctv_rgist_at,
      date: row.rcept_dt,
      shares: toNumber(row.sp_stock_lmp_cnt),
      change: toNumber(row.sp_stock_lmp_irds_cnt),
      rate: toNumber(row.sp_stock_lmp_rate),
      receipt: row.rcept_no,
    }))
    .filter((trade) => trade.change)
    .slice(0, 20);
}

export async function fetchKoreanProfile(corpCode) {
  const corp = findKoreanCompany(corpCode);
  if (!corp) return null;
  return cached(`dart:${corp.corpCode}`, 60 * 60_000, async () => {
    const [owners, blockholders, executives] = await Promise.all([
      fetchOwners(corp.corpCode),
      fetchBlockholders(corp.corpCode).catch((error) => (error instanceof DartNotConfiguredError ? Promise.reject(error) : [])),
      fetchExecutiveTrades(corp.corpCode).catch((error) => (error instanceof DartNotConfiguredError ? Promise.reject(error) : [])),
    ]);
    return { ...corp, fetchedAt: new Date().toISOString(), owners, blockholders, executives };
  });
}
