import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { rankSecSearchResults } from '../server/secFilings.mjs';
import { formatCompactCurrency, formatKoreanWonShort } from '../src/utils/format.js';
import { createPortfolioScorecard } from '../src/lib/portfolioScoring.js';
import {
  createPortfolioTwin,
  digitalTwinFormatters,
  projectFutureInvestment,
  runStressTest,
  simulateRebalance,
} from '../src/lib/digitalTwin.js';
import { createPortfolioHeatmap } from '../src/lib/portfolioHeatmap.js';
import { buildShareCardModel } from '../src/lib/shareCard.js';

test('guru search ranks Berkshire Hathaway (Warren Buffett) ahead of individual Buffett insiders', () => {
  const ranked = rankSecSearchResults('buffett', [
    { cik: '1217185', name: 'BUFFETT SUSAN T', tickers: '' },
    { cik: '1253718', name: 'BUFFETT HOWARD', tickers: '' },
    { cik: '1067983', name: 'BERKSHIRE HATHAWAY INC', tickers: 'BRK-B' },
  ]);

  assert.equal(ranked[0].cik, '1067983');
  assert.match(ranked[0].name, /Berkshire Hathaway/i);
  assert.equal(
    ranked.filter((item) => item.cik === '1067983').length,
    1,
    'duplicate CIK entries should be collapsed',
  );
});

test('compact currency formatters avoid Korean units in English mode', () => {
  assert.equal(formatKoreanWonShort(120_000_000, 'ko'), '1.2억');
  assert.equal(formatKoreanWonShort(120_000_000, 'en'), '120M');
  assert.equal(formatKoreanWonShort(500_000, 'en'), '500K');
  assert.equal(formatCompactCurrency(125_000, 'USD', 'en'), '$125K');
  assert.equal(formatCompactCurrency(1_500_000, 'USD', 'en'), '$1.5M');
  assert.equal(formatCompactCurrency(50_000_000, 'KRW', 'en'), '₩50M');
});

test('portfolio scoring recognizes English defensive metadata equally with Korean metadata', () => {
  const koItems = [
    {
      label: '채권 ETF',
      assetClass: '채권 ETF',
      style: '방어형',
      sector: '채권',
      region: '미국',
      risk: '저위험',
      detail: '+4%',
      fields: [{ label: '비중', value: '50%' }],
    },
    {
      label: '금 ETF',
      assetClass: '원자재 ETF',
      style: '배당주',
      sector: '금',
      region: '글로벌',
      risk: '저위험',
      detail: '+6%',
      fields: [{ label: '비중', value: '50%' }],
    },
  ];
  const enItems = [
    {
      label: 'Bond ETF',
      assetClass: 'Bond ETF',
      style: 'Defensive',
      sector: 'Bonds',
      region: 'US',
      risk: 'Low Risk',
      detail: '+4%',
      fields: [{ label: 'Weight', value: '50%' }],
    },
    {
      label: 'Gold ETF',
      assetClass: 'Commodity ETF',
      style: 'Dividend',
      sector: 'Gold',
      region: 'Global',
      risk: 'Low Risk',
      detail: '+6%',
      fields: [{ label: 'Weight', value: '50%' }],
    },
  ];

  const koScore = createPortfolioScorecard(koItems, { language: 'ko' });
  const enScore = createPortfolioScorecard(enItems, { language: 'en' });
  assert.equal(enScore.overall, koScore.overall);
  assert.equal(enScore.metrics.riskManagement, koScore.metrics.riskManagement);
});

test('digital twin localizes labels, warnings, presets, and English K/M units', () => {
  const twin = createPortfolioTwin(
    [
      {
        label: 'Apple',
        code: 'AAPL',
        region: 'US',
        sector: 'Technology',
        fields: [{ label: 'Market Value', value: '$100K' }],
      },
    ],
    [],
    { language: 'en' },
  );

  assert.equal(twin.totalValue, 100_000);
  const stress = runStressTest(twin, 'tech_crash', { language: 'en' });
  assert.equal(stress.presetLabel, 'Tech Selloff');

  const rebal = simulateRebalance(twin, { stock: 80, goldCash: 20 }, { language: 'en' });
  assert.ok(rebal.warnings.some((warning) => /heavily concentrated/i.test(warning)));
  assert.equal(digitalTwinFormatters.bucketLabel('goldCash', 'en'), 'Gold / Cash');

  const proj = projectFutureInvestment(twin, '$1K', 12, 7, { language: 'en' });
  assert.equal(proj.monthlyContribution, 1000);
  assert.equal(proj.scenarios[0].label, 'Conservative');
});

test('heatmap mixed-unit warning localizes to English', () => {
  const heatmap = createPortfolioHeatmap(
    [
      { fields: [{ label: '날짜', value: '2026-11-01' }, { label: '수익률', value: '+5%' }] },
      { fields: [{ label: '날짜', value: '2026-11-02' }, { label: '손익금액', value: '120000' }] },
    ],
    { language: 'en', today: new Date(2026, 10, 10) },
  );

  assert.equal(heatmap.warnings.length, 1);
  assert.match(heatmap.warnings[0].message, /percentage returns/i);
});

test('share card model respects hideAmounts privacy toggle', () => {
  const summary = {
    totals: { totalReturnRate: 14.2, holdingsCount: 2 },
    concentration: {
      topHoldings: [
        { label: 'Apple', code: 'AAPL', weightPercent: 60, returnRate: 18 },
        { label: 'Microsoft', code: 'MSFT', weightPercent: 40, returnRate: 9 },
      ],
    },
  };

  const hidden = buildShareCardModel({
    portfolioName: 'Core',
    analyticsSummary: summary,
    totalValueText: '$50,000',
    hideAmounts: true,
    language: 'en',
  });
  assert.equal(hidden.totalValueText, '');
  assert.equal(hidden.hideAmounts, true);

  const visible = buildShareCardModel({
    portfolioName: 'Core',
    analyticsSummary: summary,
    totalValueText: '$50,000',
    hideAmounts: false,
    language: 'en',
  });
  assert.equal(visible.totalValueText, '$50,000');
  assert.equal(visible.holdings.length, 2);
});

test('static SEO assets, self-hosted fonts, and Vercel security headers are configured', () => {
  for (const filePath of [
    'public/robots.txt',
    'public/sitemap.xml',
    'public/og-image.png',
    'public/favicon.ico',
    'public/fonts/gaegu-korean-400.woff2',
    'public/fonts/gaegu-korean-700.woff2',
  ]) {
    assert.ok(fs.existsSync(filePath), `${filePath} should exist`);
  }

  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.match(indexHtml, /og:image/);
  assert.match(indexHtml, /meta\s+name="description"/);
  assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com/);

  const vercelConfig = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  const globalHeaders = vercelConfig.headers.find((entry) => entry.source === '/(.*)')?.headers ?? [];
  const headerKeys = new Set(globalHeaders.map((header) => header.key));
  for (const required of [
    'Content-Security-Policy',
    'X-Frame-Options',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
  ]) {
    assert.ok(headerKeys.has(required), `Missing Vercel security header ${required}`);
  }
});
