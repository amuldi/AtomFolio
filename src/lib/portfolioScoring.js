import { buildPortfolioProfitFlow, resolveHoldingPositions } from './portfolioAnalyticsSummary.js';

function normalizeText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\ufeff/, '')
    .replace(/[\s_.\-/%()[\]]+/g, '');
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function average(values, fallback = 0) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : fallback;
}

function formatPercent(value) {
  if (!Number.isFinite(value)) {
    return '0%';
  }

  const fixed = Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2);
  const trimmed = fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0$/, '');
  return `${value > 0 ? '+' : ''}${trimmed}%`;
}

function balanceScore(values) {
  if (values.length <= 1) {
    return values.length ? 0.45 : 0;
  }

  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) {
    return 0;
  }

  const entropy = values.reduce((sum, value) => {
    if (!value) {
      return sum;
    }

    const ratio = value / total;
    return sum - ratio * Math.log(ratio);
  }, 0);

  return entropy / Math.log(values.length);
}

// How many groups the weight really spreads over (1 / Σp²). A sector holding 0.5% of the money
// used to count as a full sector, so one fund plus a few crumbs scored as "well diversified".
function effectiveGroupCount(groups) {
  const values = [...groups.values()].filter((value) => value > 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  const squares = values.reduce((sum, value) => sum + value * value, 0);
  return total > 0 && squares > 0 ? (total * total) / squares : 0;
}

function parseReturnValue(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const numeric = Number.parseFloat(trimmed.replace(/[,%\s]/g, ''));
  if (!Number.isFinite(numeric)) {
    return null;
  }

  return trimmed.includes('%') || Math.abs(numeric) > 1 ? numeric : numeric * 100;
}

function parseNumericValue(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const numeric = Number.parseFloat(trimmed.replace(/[^0-9.+-]/g, ''));
  return Number.isFinite(numeric) ? numeric : null;
}

function findFieldValue(fields, candidates) {
  const normalizedCandidates = candidates.map(normalizeText);

  for (const field of fields ?? []) {
    const label = normalizeText(field.label);
    if (normalizedCandidates.some((candidate) => label.includes(candidate))) {
      return field.value;
    }
  }

  return '';
}

function parseWeight(item) {
  const rawValue = findFieldValue(item.fields, [
    'weight',
    'allocation',
    'ratio',
    'portion',
    'portfolio',
    '비중',
    '편입비',
    '구성비',
    '보유비중',
  ]);
  const parsed = parseNumericValue(rawValue);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return rawValue.includes('%') || parsed > 1 ? parsed / 100 : parsed;
}

// Weights come from what each position is actually worth (market value, else cost), not from a
// "weight" column that most brokerage exports don't have. Without values every holding used to
// count equally, so a 73/27 two-stock portfolio scored as perfectly even while the 집중도 readout
// next to it said "높음".
function resolveWeights(items, options = {}) {
  if (Array.isArray(options.weights) && options.weights.length === items.length) {
    return { weights: options.weights, positions: null };
  }

  try {
    const positions = resolveHoldingPositions(items, {
      fxRates: options.fxRates,
      baseCurrency: options.baseCurrency,
    });
    const weights = positions.map((position) => (Number.isFinite(position.weight) ? position.weight : 0));
    const total = weights.reduce((sum, value) => sum + value, 0);
    if (total > 0.001) {
      return { weights: weights.map((value) => value / total), positions };
    }
  } catch {
    // fall through to the field-based weights below
  }

  return { weights: extractWeights(items), positions: null };
}

function extractWeights(items) {
  const explicitWeights = items.map(parseWeight);
  const explicitTotal = explicitWeights.reduce((sum, value) => sum + (value ?? 0), 0);

  if (explicitTotal > 0.001) {
    return explicitWeights.map((value) => (value ?? 0) / explicitTotal);
  }

  const equalWeight = items.length ? 1 / items.length : 0;
  return items.map(() => equalWeight);
}

function parseBuyDate(item) {
  const rawValue = findFieldValue(item.fields, [
    'buydate',
    'purchasedate',
    'acquisitiondate',
    'entrydate',
    '매수일',
    '매입일',
    '취득일',
  ]);
  const date = rawValue ? new Date(rawValue) : null;

  return date && Number.isFinite(date.getTime()) ? date : null;
}

function buildWeightedGroups(items, weights, key) {
  const groups = new Map();

  items.forEach((item, index) => {
    const label = typeof item[key] === 'string' ? item[key].trim() : '';
    if (!label) {
      return;
    }

    groups.set(label, (groups.get(label) ?? 0) + (weights[index] ?? 0));
  });

  return groups;
}

function riskBucketWeight(items, weights, keywords) {
  return items.reduce((sum, item, index) => {
    const normalized = normalizeText(item.risk);
    return keywords.some((keyword) => normalized.includes(keyword)) ? sum + weights[index] : sum;
  }, 0);
}

function defensiveShare(items, weights) {
  return items.reduce((sum, item, index) => {
    const assetClass = normalizeText(item.assetClass);
    const style = normalizeText(item.style);
    const sector = normalizeText(item.sector);

    if (
      assetClass.includes('채권') ||
      assetClass.includes('원자재') ||
      assetClass.includes('현금') ||
      assetClass.includes('bond') ||
      assetClass.includes('fixedincome') ||
      assetClass.includes('treasury') ||
      assetClass.includes('commodit') ||
      assetClass.includes('cash') ||
      assetClass.includes('gold') ||
      style.includes('배당') ||
      style.includes('방어') ||
      style.includes('가치') ||
      style.includes('dividend') ||
      style.includes('defensive') ||
      style.includes('value') ||
      style.includes('income') ||
      sector === '금' ||
      sector.includes('필수소비재') ||
      sector.includes('gold') ||
      sector.includes('consumerstaples') ||
      sector.includes('staples') ||
      sector.includes('utilities') ||
      sector.includes('bond')
    ) {
      return sum + weights[index];
    }

    return sum;
  }, 0);
}

function groupedTimingScore(dates) {
  if (!dates.length) {
    return 0.55;
  }

  if (dates.length === 1) {
    return 0.5;
  }

  const sorted = [...dates].sort((left, right) => left.getTime() - right.getTime());
  const uniqueMonths = new Set(
    sorted.map((date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`),
  ).size;
  const uniqueDays = new Set(sorted.map((date) => date.toISOString().slice(0, 10))).size;
  const spanDays = (sorted[sorted.length - 1].getTime() - sorted[0].getTime()) / 86400000;
  const monthSpread = clamp(uniqueMonths / Math.min(sorted.length, 6), 0, 1);
  const daySpread = clamp(uniqueDays / sorted.length, 0, 1);
  const timeSpanScore = clamp(spanDays / 180, 0, 1);

  return average([monthSpread, daySpread, timeSpanScore], 0.55);
}

// ── Calibration ────────────────────────────────────────────────────────────────────────────
// Anchors come from public references rather than from tuning to the sample files:
//  • Diversification: the effective number of holdings is 1/HHI (State Street, "The Fallacy of
//    Concentration"); SSGA cites ~25–30 stocks as removing most company-specific risk, so the
//    holding-count credit is logarithmic and reaches full marks at an effective 30 (not 12).
//  • Stability: Morningstar's Portfolio Risk Score is volatility-based, mapping volatility to a
//    score through anchor points. Annualised volatility here = monthly σ × √12, mapped with
//    anchors around the S&P 500's ≈16% long-run σ (1975–2024). Max drawdown is added as a
//    separate tail measure, as Morningstar's risk guide pairs the two.
//  • Profitability: judged against ≈8–10% a year, the S&P 500's long-run return (CAGR ≈10%).
//    Returns of a year or more are annualised; shorter ones are NOT (GIPS bars annualising
//    sub-year performance), and the old volatility penalty is gone from this axis because
//    stability already carries it (it was counted twice).
const MIN_SERIES_RETURNS = 3;
const SERIES_FULL_WEIGHT_RETURNS = 12;
const SQRT_12 = Math.sqrt(12);
const DAYS_PER_MONTH = 30.44;
const VOLATILITY_ANCHORS = [
  [8, 92],
  [12, 78],
  [16, 62],
  [22, 45],
  [30, 30],
  [45, 16],
];
const REFERENCE_ANNUAL_RETURN = 8;
const RETURN_SCALE = 12;

function interpolate(anchors, x) {
  if (x <= anchors[0][0]) {
    return anchors[0][1];
  }
  for (let index = 1; index < anchors.length; index += 1) {
    const [x1, y1] = anchors[index];
    if (x <= x1) {
      const [x0, y0] = anchors[index - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return anchors[anchors.length - 1][1];
}

function logistic(value) {
  return 1 / (1 + Math.exp(-value));
}

function dateMs(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : NaN;
}

// One portfolio's monthly flow, or several portfolios' flows laid side by side (a holding in two
// portfolios stays two holdings).
function mergeProfitFlows(flows) {
  if (flows.length === 1) {
    return flows[0];
  }

  const byPeriod = new Map();
  flows.forEach((flow, groupIndex) => {
    for (const point of flow) {
      const merged = byPeriod.get(point.periodKey) ?? {
        periodKey: point.periodKey,
        endDate: point.endDate,
        holdings: [],
      };
      if (point.endDate > merged.endDate) {
        merged.endDate = point.endDate;
      }
      for (const holding of point.holdings ?? []) {
        merged.holdings.push({ ...holding, key: `${groupIndex}:${holding.key}` });
      }
      byPeriod.set(point.periodKey, merged);
    }
  });
  return [...byPeriod.values()].sort((left, right) => (left.periodKey < right.periodKey ? -1 : 1));
}

// Period return over the holdings present in BOTH snapshots, so a stock added (or dropped) between
// two months doesn't register as a jump in performance.
function pairReturn(previous, current) {
  const previousByKey = new Map((previous.holdings ?? []).map((holding) => [holding.key, holding]));
  let previousProfit = 0;
  let previousCost = 0;
  let currentProfit = 0;
  let currentCost = 0;
  let common = 0;

  for (const holding of current.holdings ?? []) {
    const before = previousByKey.get(holding.key);
    if (!before) {
      continue;
    }
    const values = [
      before.profitAmount,
      before.marketValue,
      holding.profitAmount,
      holding.marketValue,
    ];
    if (!values.every((value) => Number.isFinite(value))) {
      continue;
    }
    const costBefore = before.marketValue - before.profitAmount;
    const costNow = holding.marketValue - holding.profitAmount;
    if (costBefore <= 0 || costNow <= 0) {
      continue;
    }
    previousProfit += before.profitAmount;
    previousCost += costBefore;
    currentProfit += holding.profitAmount;
    currentCost += costNow;
    common += 1;
  }

  if (common) {
    return (1 + currentProfit / currentCost) / (1 + previousProfit / previousCost) - 1;
  }

  if (Number.isFinite(previous.returnRate) && Number.isFinite(current.returnRate)) {
    return (1 + current.returnRate / 100) / (1 + previous.returnRate / 100) - 1;
  }

  return NaN;
}

function summarizeReturnSeries(flow) {
  const series = [];
  for (let index = 1; index < flow.length; index += 1) {
    const change = pairReturn(flow[index - 1], flow[index]);
    const days = (dateMs(flow[index].endDate) - dateMs(flow[index - 1].endDate)) / 86400000;
    if (!Number.isFinite(change) || !Number.isFinite(days) || days <= 0) {
      continue;
    }
    series.push({ change: clamp(change, -0.9, 3), months: Math.max(1, days / DAYS_PER_MONTH) });
  }

  if (series.length < MIN_SERIES_RETURNS) {
    return { count: series.length, usable: false };
  }

  // Returns across a gap of several months are scaled to one month before σ is annualised.
  const monthly = series.map((point) => point.change / Math.sqrt(point.months));
  const mean = average(monthly);
  const sampleVariance =
    monthly.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (monthly.length - 1);
  let level = 1;
  let peak = 1;
  let drawdown = 0;
  for (const point of series) {
    level *= 1 + point.change;
    peak = Math.max(peak, level);
    drawdown = Math.min(drawdown, level / peak - 1);
  }

  return {
    count: series.length,
    usable: true,
    annualVolatility: Math.sqrt(sampleVariance) * SQRT_12 * 100,
    maxDrawdown: drawdown * 100,
    totalReturn: (level - 1) * 100,
    years: series.reduce((sum, point) => sum + point.months, 0) / 12,
  };
}

const SCORECARD_COPY = {
  ko: {
    profitability: (portfolioReturn, positiveShare, basis) =>
      `${
        basis.annualized
          ? `연환산 수익률 ${formatPercent(portfolioReturn)}(${basis.years.toFixed(1)}년 기준)`
          : `누적 수익률 ${formatPercent(portfolioReturn)}(1년 미만이라 연환산하지 않음)`
      }, 비중 기준 플러스 종목 ${Math.round(positiveShare * 100)}%를 반영했습니다.`,
    diversification: (effectiveHoldings, sectorGroups, regionGroups, assetGroups) =>
      `실질 보유 종목 ${effectiveHoldings.toFixed(1)}개, 분야 ${sectorGroups.size}개, 지역 ${regionGroups.size}개, 자산군 ${assetGroups.size}개로 분산도를 계산했습니다.`,
    riskManagement: (highRiskShare, lowRiskShare, defensiveWeight, concentrationPenalty) =>
      `고위험 비중 ${Math.round(highRiskShare * 100)}%, 저위험 비중 ${Math.round(
        lowRiskShare * 100,
      )}%, 방어형 비중 ${Math.round(defensiveWeight * 100)}%, 집중위험 ${Math.round(
        concentrationPenalty * 100,
      )}%를 반영했습니다.`,
    composition: (metadataCoverage, assetBalance, sectorBalance) =>
      `메타데이터 충실도 ${Math.round(metadataCoverage)}%, 자산군 균형 ${Math.round(
        assetBalance * 100,
      )}점, 분야 균형 ${Math.round(sectorBalance * 100)}점 기준입니다.`,
    timing: (buyDates, timingDiscipline) =>
      buyDates.length
        ? `매수일 ${buyDates.length}건을 기준으로 시점 분산도 ${Math.round(
            timingDiscipline * 100,
          )}점을 반영했습니다. 한 시점에 몰릴수록 점수가 내려갑니다.`
        : '매수일 데이터가 없어 이 항목은 측정하지 않았고, 종합 점수에서도 뺐습니다.',
    stability: (series, defensiveWeight, highRiskShare) =>
      series.usable
        ? `연환산 변동성 ${series.annualVolatility.toFixed(1)}%, 최대 낙폭 ${series.maxDrawdown.toFixed(
            1,
          )}% (월별 기록 ${series.count + 1}개 기준${
            series.count < SERIES_FULL_WEIGHT_RETURNS ? ', 1년 미만이라 위험 등급과 섞어 계산' : ''
          }), 방어형 비중 ${Math.round(defensiveWeight * 100)}%입니다.`
        : `월별 기록이 부족해(4개월 미만) 위험 등급 기준으로 추정했습니다. 고위험 ${Math.round(
            highRiskShare * 100,
          )}%, 방어형 ${Math.round(defensiveWeight * 100)}%.`,
  },
  en: {
    profitability: (portfolioReturn, positiveShare, basis) =>
      `${
        basis.annualized
          ? `Annualised return ${formatPercent(portfolioReturn)} (${basis.years.toFixed(1)} yrs)`
          : `Cumulative return ${formatPercent(portfolioReturn)} (under a year, not annualised)`
      }, ${Math.round(positiveShare * 100)}% of the weight in profit.`,
    diversification: (effectiveHoldings, sectorGroups, regionGroups, assetGroups) =>
      `Effective holdings ${effectiveHoldings.toFixed(1)}, fields ${sectorGroups.size}, regions ${regionGroups.size}, asset classes ${assetGroups.size}.`,
    riskManagement: (highRiskShare, lowRiskShare, defensiveWeight, concentrationPenalty) =>
      `High-risk share ${Math.round(highRiskShare * 100)}%, low-risk share ${Math.round(
        lowRiskShare * 100,
      )}%, defensive share ${Math.round(defensiveWeight * 100)}%, concentration risk ${Math.round(
        concentrationPenalty * 100,
      )}%.`,
    composition: (metadataCoverage, assetBalance, sectorBalance) =>
      `Metadata coverage ${Math.round(metadataCoverage)}%, asset-class balance ${Math.round(
        assetBalance * 100,
      )} pts, field balance ${Math.round(sectorBalance * 100)} pts.`,
    timing: (buyDates, timingDiscipline) =>
      buyDates.length
        ? `Based on ${buyDates.length} buy dates, timing spread scored ${Math.round(
            timingDiscipline * 100,
          )} pts. The more purchases cluster in one period, the lower the score.`
        : 'No buy-date data, so this axis is not measured and is left out of the overall score.',
    stability: (series, defensiveWeight, highRiskShare) =>
      series.usable
        ? `Annualised volatility ${series.annualVolatility.toFixed(1)}%, max drawdown ${series.maxDrawdown.toFixed(
            1,
          )}% (${series.count + 1} monthly records${
            series.count < SERIES_FULL_WEIGHT_RETURNS ? '; under a year, blended with risk labels' : ''
          }), defensive share ${Math.round(defensiveWeight * 100)}%.`
        : `Fewer than 4 monthly records, so stability is estimated from risk labels: high-risk ${Math.round(
            highRiskShare * 100,
          )}%, defensive ${Math.round(defensiveWeight * 100)}%.`,
  },
};

export const SCORE_WEIGHT_PRESETS = {
  balanced: {
    profitability: 0.2,
    diversification: 0.22,
    riskManagement: 0.2,
    composition: 0.16,
    timing: 0.08,
    stability: 0.14,
  },
  returnFocus: {
    profitability: 0.28,
    diversification: 0.24,
    riskManagement: 0.16,
    composition: 0.12,
    timing: 0.08,
    stability: 0.12,
  },
  longTermReturnFocus: {
    profitability: 0.24,
    diversification: 0.22,
    riskManagement: 0.12,
    composition: 0.12,
    timing: 0.04,
    stability: 0.26,
  },
  stabilityFocus: {
    profitability: 0.12,
    diversification: 0.18,
    riskManagement: 0.24,
    composition: 0.18,
    timing: 0.08,
    stability: 0.2,
  },
};

// One overall number per weighting style. The six axis scores never change with the style — only
// how they are added up does — so the drawer shows all four results side by side instead of
// making the user click through buttons that redraw an identical radar.
// `unmeasured` lists axes with no data behind them (e.g. timing without buy dates); they are left
// out and the remaining weights are rescaled, instead of a made-up neutral score counting 8%.
export function overallScoreFor(metrics, preset = 'balanced', unmeasured = []) {
  const weights = SCORE_WEIGHT_PRESETS[preset] ?? SCORE_WEIGHT_PRESETS.balanced;
  const used = Object.entries(weights).filter(([key]) => !unmeasured.includes(key));
  const totalWeight = used.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  return Math.round(
    used.reduce((sum, [key, weight]) => sum + (Number(metrics?.[key]) || 0) * weight, 0) / totalWeight,
  );
}

export function createPortfolioScorecard(items, language = 'ko', options = {}) {
  const { weightPreset = 'balanced' } = options;
  const count = Math.max(items.length, 1);
  const { weights, positions } = resolveWeights(items, options);
  const returnEntries = items
    .map((item, index) => ({ value: parseReturnValue(item.detail), weight: weights[index] ?? 0 }))
    .filter((entry) => Number.isFinite(entry.value));
  const returns = returnEntries.map((entry) => entry.value);
  // Weighted by position size: a 2% position that tripled used to count as much as the 40% one.
  const returnWeightTotal = returnEntries.reduce((sum, entry) => sum + entry.weight, 0);
  const weightedAverageReturn =
    returnWeightTotal > 0
      ? returnEntries.reduce((sum, entry) => sum + entry.value * entry.weight, 0) / returnWeightTotal
      : average(returns, 0);
  // The portfolio's own return is total profit over total cost (what the summary shows), not the
  // mean of per-stock returns; the mean is only the fallback when cost data is missing.
  const costTotal = (positions ?? []).reduce(
    (sum, position) =>
      sum + (Number.isFinite(position.buyAmount) && Number.isFinite(position.profitAmount) ? position.buyAmount : 0),
    0,
  );
  const profitTotal = (positions ?? []).reduce(
    (sum, position) =>
      sum + (Number.isFinite(position.buyAmount) && Number.isFinite(position.profitAmount) ? position.profitAmount : 0),
    0,
  );
  const cumulativeReturn = costTotal > 0 ? (profitTotal / costTotal) * 100 : weightedAverageReturn;
  const positiveShare = returnWeightTotal > 0
    ? returnEntries.filter((entry) => entry.value >= 0).reduce((sum, entry) => sum + entry.weight, 0) /
      returnWeightTotal
    : 0.5;
  const sectorGroups = buildWeightedGroups(items, weights, 'sector');
  const regionGroups = buildWeightedGroups(items, weights, 'region');
  const styleGroups = buildWeightedGroups(items, weights, 'style');
  const assetGroups = buildWeightedGroups(items, weights, 'assetClass');
  const metadataCoverage =
    average(
      items.map((item) => {
        const filled = [item.region, item.sector, item.style, item.risk, item.assetClass].filter(Boolean).length;
        return filled / 5;
      }),
      0.4,
    ) * 100;
  const sectorBalance = balanceScore([...sectorGroups.values()]);
  const regionBalance = balanceScore([...regionGroups.values()]);
  const styleBalance = balanceScore([...styleGroups.values()]);
  const assetBalance = balanceScore([...assetGroups.values()]);
  const effectiveHoldings = weights.length
    ? 1 / weights.reduce((sum, value) => sum + value * value, 0)
    : 1;
  // Logarithmic credit: 1 → 0, ~5 → 0.47, ~10 → 0.68, ~30 → 1 (the "25–30 stocks" rule of thumb).
  const holdingSpread = clamp(Math.log(Math.max(effectiveHoldings, 1)) / Math.log(30), 0, 1);
  const concentrationPenalty = 1 - clamp((effectiveHoldings - 1) / Math.max(count - 1, 1), 0, 1);
  const sectorSpread = clamp(effectiveGroupCount(sectorGroups) / 6, 0, 1);
  const regionSpread = clamp(effectiveGroupCount(regionGroups) / 4, 0, 1);
  const styleSpread = clamp(effectiveGroupCount(styleGroups) / 4, 0, 1);
  const assetSpread = clamp(effectiveGroupCount(assetGroups) / 3, 0, 1);
  const highRiskShare = riskBucketWeight(items, weights, ['고위험', 'highrisk', 'aggressive', 'speculative']);
  const lowRiskShare = riskBucketWeight(items, weights, ['저위험', 'lowrisk', 'conservative']);
  const mediumRiskShare = riskBucketWeight(items, weights, ['중위험', 'mediumrisk', 'moderate', 'balanced']);
  const defensiveWeight = defensiveShare(items, weights);
  const buyDates = items.map(parseBuyDate).filter(Boolean);
  const timingDiscipline = groupedTimingScore(buyDates);

  // Monthly history → volatility / drawdown / time span. Several portfolios (the "all combined"
  // score) arrive as separate timelines so one ticker in two accounts stays two holdings.
  const timelineGroups = options.timelineGroups ?? (options.timelineItems ? [options.timelineItems] : []);
  let series = { count: 0, usable: false };
  if (timelineGroups.length) {
    try {
      const flows = timelineGroups
        .map((group) =>
          buildPortfolioProfitFlow(group, { fxRates: options.fxRates, baseCurrency: options.baseCurrency }),
        )
        .filter((flow) => flow.length);
      series = flows.length ? summarizeReturnSeries(mergeProfitFlows(flows)) : series;
    } catch {
      series = { count: 0, usable: false };
    }
  }
  const nowMs = options.now ? dateMs(options.now) : Date.now();
  const earliestBuyMs = buyDates.length ? Math.min(...buyDates.map((date) => date.getTime())) : NaN;
  const buyHorizonYears = Number.isFinite(earliestBuyMs) ? (nowMs - earliestBuyMs) / (365.25 * 86400000) : 0;
  const horizonYears = Math.max(series.usable ? series.years : 0, buyHorizonYears);
  // GIPS: performance under a year is not annualised.
  const annualized = horizonYears >= 1 && cumulativeReturn > -99;
  const evaluatedReturn = annualized
    ? ((1 + cumulativeReturn / 100) ** (1 / horizonYears) - 1) * 100
    : cumulativeReturn;

  const profitability = clamp(
    returns.length || costTotal > 0
      ? 18 +
          80 * logistic((evaluatedReturn - REFERENCE_ANNUAL_RETURN) / RETURN_SCALE) +
          (positiveShare - 0.5) * 10
      : 54,
    18,
    98,
  );
  const diversification = clamp(
    18 +
      holdingSpread * 24 +
      assetSpread * 18 +
      sectorSpread * 16 +
      regionSpread * 12 +
      styleSpread * 8 +
      average([sectorBalance, regionBalance, styleBalance, assetBalance], 0.3) * 18 -
      concentrationPenalty * 8,
    18,
    98,
  );
  const riskManagement = clamp(
    24 +
      diversification * 0.26 +
      lowRiskShare * 18 +
      mediumRiskShare * 8 +
      defensiveWeight * 16 -
      highRiskShare * 14 -
      concentrationPenalty * 16,
    18,
    98,
  );
  const composition = clamp(
    22 +
      metadataCoverage * 0.2 +
      assetSpread * 20 +
      assetBalance * 14 +
      sectorBalance * 12 +
      regionBalance * 10 +
      holdingSpread * 10,
    20,
    98,
  );
  const timing = clamp(
    buyDates.length ? 28 + timingDiscipline * 42 + holdingSpread * 8 + defensiveWeight * 6 : 50,
    22,
    96,
  );
  // Realised volatility and drawdown when there are at least 4 monthly records; otherwise an
  // estimate from the holdings' risk labels (flagged in the explanation).
  const drawdownPenalty = series.usable ? clamp((-series.maxDrawdown - 5) * 0.5, 0, 22) : 0;
  const labelStability =
    62 +
    defensiveWeight * 16 +
    lowRiskShare * 10 +
    assetSpread * 6 -
    highRiskShare * 18 -
    concentrationPenalty * 10;
  const realizedStability = series.usable
    ? interpolate(VOLATILITY_ANCHORS, series.annualVolatility) -
      drawdownPenalty +
      defensiveWeight * 6 +
      lowRiskShare * 4 -
      highRiskShare * 6
    : labelStability;
  // A σ from a handful of months is noisy, so the measured figure only takes over gradually: full
  // weight at 12 monthly returns, a proportional share below that, the rest from the risk labels.
  const seriesWeight = series.usable ? clamp(series.count / SERIES_FULL_WEIGHT_RETURNS, 0, 1) : 0;
  const stability = clamp(
    seriesWeight * realizedStability + (1 - seriesWeight) * labelStability,
    16,
    98,
  );
  const unmeasured = buyDates.length ? [] : ['timing'];

  const metrics = {
    profitability: Math.round(profitability),
    diversification: Math.round(diversification),
    riskManagement: Math.round(riskManagement),
    composition: Math.round(composition),
    timing: Math.round(timing),
    stability: Math.round(stability),
  };
  const overall = overallScoreFor(metrics, weightPreset, unmeasured);

  const copy = SCORECARD_COPY[language] ?? SCORECARD_COPY.ko;
  const explanations = {
    profitability: copy.profitability(evaluatedReturn, positiveShare, {
      annualized,
      years: horizonYears,
    }),
    diversification: copy.diversification(
      effectiveHoldings,
      sectorGroups,
      regionGroups,
      assetGroups,
    ),
    riskManagement: copy.riskManagement(
      highRiskShare,
      lowRiskShare,
      defensiveWeight,
      concentrationPenalty,
    ),
    composition: copy.composition(metadataCoverage, assetBalance, sectorBalance),
    timing: copy.timing(buyDates, timingDiscipline),
    stability: copy.stability(series, defensiveWeight, highRiskShare),
  };

  return {
    metrics,
    overall,
    explanations,
    // Axes with no data behind them; overallScoreFor() leaves them out.
    unmeasured,
    // What the return-based axes were computed from, for display and debugging.
    basis: {
      evaluatedReturn,
      annualized,
      horizonYears,
      series: series.usable
        ? {
            months: series.count + 1,
            annualVolatility: series.annualVolatility,
            maxDrawdown: series.maxDrawdown,
          }
        : null,
    },
  };
}
