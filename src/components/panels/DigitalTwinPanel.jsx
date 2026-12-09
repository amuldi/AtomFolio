import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyMarketScenario,
  createPortfolioTwin,
  digitalTwinFormatters,
  projectFutureInvestment,
  runStressTest,
  simulateRebalance,
} from '../../lib/digitalTwin.js';
import { formatKoreanWonShort } from '../../utils/format.js';

const STRESS_PRESETS = [
  ['tech_crash', '기술주 급락'],
  ['rate_hike', '금리 상승'],
  ['usd_krw_up', '환율 급등'],
  ['global_recession', '글로벌 경기침체'],
  ['defensive_market', '방어장세'],
];

const BUCKET_FIELDS = [
  ['stock', '주식'],
  ['dividend', '배당'],
  ['goldCash', '금/현금'],
  ['reit', '리츠'],
  ['other', '기타'],
];
const SCENARIO_PLACEHOLDERS = {
  globalShock: '-7',
  usShock: '0',
  techShock: '-8',
  goldCashShock: '3',
  bondShock: '4',
  reitShock: '-5',
};
const TARGET_PLACEHOLDERS = {
  stock: '50',
  dividend: '20',
  goldCash: '15',
  reit: '5',
  other: '10',
};
const INVESTMENT_RETURN_PRESETS = [
  { key: 'stable', label: '안정적', sentenceLabel: '안정적으로', scenarioLabel: '안정', rate: 4 },
  { key: 'balanced', label: '중간', sentenceLabel: '적당히', scenarioLabel: '기본', rate: 7 },
  {
    key: 'aggressive',
    label: '공격적',
    sentenceLabel: '공격적으로',
    scenarioLabel: '공격',
    rate: 10,
  },
];
const RETURN_SLIDER_TICKS = [
  { label: '0%', value: 0 },
  { label: '안정', value: 4 },
  { label: '중간', value: 7 },
  { label: '공격', value: 10 },
  { label: '15%', value: 15 },
  { label: '20%', value: 20 },
];
const MONTHLY_SLIDER_TICKS = [
  { label: '0원', value: 0 },
  { label: '50만', value: 500000 },
  { label: '100만', value: 1000000 },
  { label: '200만', value: 2000000 },
  { label: '300만', value: 3000000 },
];
const PERIOD_SLIDER_TICKS = [
  { label: '1년', value: 1 },
  { label: '5년', value: 5 },
  { label: '10년', value: 10 },
  { label: '20년', value: 20 },
  { label: '30년', value: 30 },
];

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatRateNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  const rounded = Math.round(numeric * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

function resolveReturnProfile(rate) {
  const numeric = Number(rate);
  if (!Number.isFinite(numeric) || numeric <= 5) {
    return { key: 'stable', label: '안정적', sentenceLabel: '안정적으로' };
  }
  if (numeric <= 8.5) {
    return { key: 'balanced', label: '중간', sentenceLabel: '적당히' };
  }
  if (numeric <= 13) {
    return { key: 'aggressive', label: '공격적', sentenceLabel: '공격적으로' };
  }
  return { key: 'highGrowth', label: '초공격적', sentenceLabel: '매우 공격적으로' };
}

function formatPercentValue(value) {
  return digitalTwinFormatters.formatPercent(Number(value ?? 0), 1);
}

function toneClassForValue(value) {
  const numeric = Number(value);

  if (numeric > 0) {
    return 'is-up';
  }

  if (numeric < 0) {
    return 'is-down';
  }

  return '';
}

function formatKoreanWonWithUnit(value) {
  const short = formatKoreanWonShort(Number(value ?? 0));
  if (!short || short === '0') return '0원';
  return /원$/.test(short) ? short : `${short} 원`;
}

function formatMoney(value, source) {
  const prefix = source === 'weight' || source === 'equal' ? '' : '₩';
  return `${prefix}${formatKoreanWonShort(Number(value ?? 0))}`;
}

function formatInvestmentMoney(value) {
  return `₩${formatKoreanWonShort(Number(value ?? 0))}`;
}

function formatSignedInvestmentMoney(value) {
  const numeric = Number(value ?? 0);
  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '';

  return `${sign}₩${formatKoreanWonShort(Math.abs(numeric))}`;
}

function formatDuration(months) {
  const numeric = Math.max(1, Math.round(Number(months ?? 0)));
  const years = Math.floor(numeric / 12);
  const remainingMonths = numeric % 12;

  if (years > 0 && remainingMonths === 0) {
    return `${years}년`;
  }

  if (years > 0) {
    return `${years}년 ${remainingMonths}개월`;
  }

  return `${numeric}개월`;
}

function findBaseProjection(projection) {
  return (
    projection?.scenarios?.find((scenario) => scenario.key === 'base') ??
    projection?.scenarios?.[0] ??
    null
  );
}

function createInvestmentTwin(twin) {
  if (twin.valueSource === 'weight' || twin.valueSource === 'equal') {
    return {
      ...twin,
      totalValue: 0,
      valueSource: 'position',
    };
  }

  return twin;
}

function NumberInput({ label, value, suffix = '%', placeholder = '', min, max, onChange }) {
  return (
    <label className="twin-control-row">
      <span>{label}</span>
      <span className="twin-input-wrap">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          min={min}
          max={max}
          onChange={(event) =>
            onChange(clampInput(event.target.value, min ?? -Infinity, max ?? Infinity))
          }
        />
        <em>{suffix}</em>
      </span>
    </label>
  );
}

// Smooth slider + synchronized direct input:
// - Dragging moves the thumb continuously at 60fps without CSS lag (is-dragging disables track transition)
// - Clicking a tick or typing animates the thumb smoothly into place
// - Direct input supports values beyond the slider's visual range (clamped only for thumb display)
function TwinRangeControl({
  label,
  badge,
  value,
  sliderMin,
  sliderMax,
  snapStep,
  keyboardStep,
  inputMin,
  inputMax,
  prefix = '',
  suffix = '',
  inputMode = 'decimal',
  formatInputValue,
  parseInputValue,
  ticks = [],
  onChange,
}) {
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const [visualValue, setVisualValue] = useState(null);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatInputValue(value));

  useEffect(() => {
    if (!focused) {
      setDraft(formatInputValue(value));
    }
  }, [value, focused, formatInputValue]);

  useEffect(() => {
    if (!dragging) return undefined;
    const handleWindowPointerEnd = () => {
      draggingRef.current = false;
      setDragging(false);
      setVisualValue(null);
    };
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    return () => {
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  }, [dragging]);

  const numericValue = Number.isFinite(Number(value)) ? Number(value) : sliderMin;
  const activeVisual = dragging && visualValue != null ? visualValue : numericValue;
  const clampedVisual = clampNumber(activeVisual, sliderMin, sliderMax);
  const percent =
    sliderMax > sliderMin ? ((clampedVisual - sliderMin) / (sliderMax - sliderMin)) * 100 : 0;

  const snapValue = (raw) => {
    const stepped = Math.round(raw / snapStep) * snapStep;
    const precision = snapStep < 1 ? Math.ceil(-Math.log10(snapStep)) : 0;
    const rounded = precision > 0 ? Number(stepped.toFixed(precision)) : Math.round(stepped);
    return clampNumber(rounded, sliderMin, sliderMax);
  };

  const handleRangeChange = (event) => {
    const raw = Number(event.target.value);
    if (!Number.isFinite(raw)) return;
    if (draggingRef.current) {
      setVisualValue(raw);
    }
    const snapped = snapValue(raw);
    if (snapped !== numericValue) {
      onChange(snapped);
    }
  };

  const handleRangeKeyDown = (event) => {
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown'
    ) {
      return;
    }
    event.preventDefault();
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
    const step = keyboardStep ?? snapStep;
    const next = clampNumber(
      Math.round((numericValue + direction * step) / snapStep) * snapStep,
      sliderMin,
      sliderMax,
    );
    onChange(next);
  };

  const finishDrag = () => {
    draggingRef.current = false;
    setDragging(false);
    setVisualValue(null);
  };

  const handleInputChange = (event) => {
    const rawText = event.target.value;
    setDraft(rawText);
    const parsed = parseInputValue(rawText);
    if (parsed != null && Number.isFinite(parsed)) {
      onChange(clampNumber(parsed, inputMin, inputMax));
    }
  };

  const handleInputBlur = () => {
    setFocused(false);
    const parsed = parseInputValue(draft);
    if (parsed != null && Number.isFinite(parsed)) {
      const clamped = clampNumber(parsed, inputMin, inputMax);
      onChange(clamped);
      setDraft(formatInputValue(clamped));
    } else {
      setDraft(formatInputValue(numericValue));
    }
  };

  return (
    <div className={`twin-slider${dragging ? ' is-dragging' : ''}`}>
      <div className="twin-slider__head">
        <div className="twin-slider__meta">
          <span className="twin-choice-label">{label}</span>
          {badge ? <span className="twin-slider__badge">{badge}</span> : null}
        </div>
        <label
          className="twin-slider__input-box"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {prefix ? <em className="twin-slider__prefix">{prefix}</em> : null}
          <input
            type="text"
            inputMode={inputMode}
            value={draft}
            aria-label={`${label} 직접 입력`}
            onFocus={(event) => {
              setFocused(true);
              event.currentTarget.select();
            }}
            onChange={handleInputChange}
            onBlur={handleInputBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
          />
          {suffix ? <em>{suffix}</em> : null}
        </label>
      </div>

      <div
        className="twin-slider__track-wrap"
        style={{ '--slider-pct': `${percent.toFixed(3)}%` }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="twin-slider__rail" aria-hidden="true">
          <div className="twin-slider__fill" />
          <div className="twin-slider__thumb" />
        </div>
        <input
          type="range"
          className="twin-slider__native"
          min={sliderMin}
          max={sliderMax}
          step="any"
          value={clampedVisual}
          aria-label={label}
          aria-valuemin={sliderMin}
          aria-valuemax={sliderMax}
          aria-valuenow={numericValue}
          onPointerDown={(event) => {
            event.stopPropagation();
            draggingRef.current = true;
            setDragging(true);
          }}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onBlur={finishDrag}
          onChange={handleRangeChange}
          onKeyDown={handleRangeKeyDown}
        />
      </div>

      {ticks.length ? (
        <div className="twin-slider__ticks">
          {ticks.map((tick, index) => {
            const isActive = Math.abs(numericValue - tick.value) < snapStep * 0.5;
            const tickPct =
              sliderMax > sliderMin
                ? clampNumber(((tick.value - sliderMin) / (sliderMax - sliderMin)) * 100, 0, 100)
                : 0;
            const edgeClass =
              index === 0 ? ' is-start' : index === ticks.length - 1 ? ' is-end' : '';
            return (
              <button
                key={tick.label}
                type="button"
                className={`twin-slider__tick${edgeClass}${isActive ? ' is-active' : ''}`}
                style={{ left: `${tickPct.toFixed(3)}%` }}
                onClick={() => onChange(tick.value)}
              >
                {tick.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

const SHOCK_LABELS = [
  ['globalShock', '전체 시장'],
  ['usShock', '미국 자산'],
  ['techShock', '기술주'],
  ['goldCashShock', '금/현금'],
  ['bondShock', '채권'],
  ['reitShock', '리츠'],
];

function signedPercent(value, digits = 0) {
  const numeric = Number(value ?? 0);
  const sign = numeric > 0 ? '+' : numeric < 0 ? '−' : '';
  return `${sign}${Math.abs(numeric).toFixed(digits)}%`;
}

// Amounts only mean something when the portfolio has real values; a weight-only or equal-weight
// import has no won amounts to show.
const hasMoneyValues = (twin) =>
  twin.valueSource === 'marketValue' || twin.valueSource === 'position';

// Clamp what is typed into a % field so a stray digit can't become 5,020,155%.
function clampInput(value, min, max) {
  const text = String(value);
  if (text === '' || text === '-' || text === '.') return text;
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return text;
  return numeric < min ? String(min) : numeric > max ? String(max) : text;
}

// Experiment outcome card shown inside its own section (시장 시나리오 / 충격 테스트 / 리밸런싱).
function ExperimentResult({ result, twin, resultRef, title, onDismiss }) {
  const money = hasMoneyValues(twin);

  if (result.type === 'rebalance') {
    const moves = result.comparison.filter((item) => Math.abs(item.difference) >= 0.01);
    return (
      <section ref={resultRef} className="twin-outcome" aria-live="polite">
        <header>
          <span>{title ?? '리밸런싱 결과'}</span>
          <div className="twin-outcome__header-right">
            <strong>
              위험 점수 {result.riskScoreBefore} → {result.riskScoreAfter}
            </strong>
            {onDismiss ? (
              <button
                type="button"
                className="twin-outcome__close"
                aria-label="결과 닫기"
                onClick={onDismiss}
              >
                ×
              </button>
            ) : null}
          </div>
        </header>
        {result.warnings.length ? (
          <ul className="twin-outcome__warnings">
            {result.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
        <ul className="twin-outcome__rows">
          {result.comparison.map((item) => {
            const move = Math.abs(item.difference) >= 0.01;
            const buy = item.tradeValue > 0;
            return (
              <li key={item.key}>
                <span>{digitalTwinFormatters.bucketLabel(item.key)}</span>
                <b>
                  {(item.currentWeight * 100).toFixed(0)}% → {(item.targetWeight * 100).toFixed(0)}%
                </b>
                <em className={move ? (buy ? 'is-up' : 'is-down') : ''}>
                  {!move
                    ? '그대로'
                    : money
                      ? `${formatKoreanWonShort(Math.abs(item.tradeValue))} ${buy ? '더 사기' : '줄이기'}`
                      : `${signedPercent(item.difference * 100)}p`}
                </em>
              </li>
            );
          })}
        </ul>
        <p className="twin-outcome__note">
          {moves.length
            ? '비중만 비교한 결과예요. 세금과 수수료는 계산에 넣지 않았어요.'
            : '목표 비중이 지금과 거의 같아요.'}
        </p>
      </section>
    );
  }

  const assumptions = SHOCK_LABELS.filter(([key]) => result.scenario?.[key])
    .map(([key, label]) => `${label} ${signedPercent(result.scenario[key])}`)
    .join(' · ');
  const rows = [...result.positions].sort((left, right) => left.changeValue - right.changeValue);
  const shown = rows.slice(0, 5);
  const maxChange = Math.max(1, ...rows.map((row) => Math.abs(row.changeValue)));

  return (
    <section ref={resultRef} className="twin-outcome" aria-live="polite">
      <header>
        <span>{title ?? result.presetLabel ?? '시장 시나리오 결과'}</span>
        <div className="twin-outcome__header-right">
          <strong className={toneClassForValue(result.returnRate)}>
            {signedPercent(result.returnRate, 1)}
          </strong>
          {onDismiss ? (
            <button
              type="button"
              className="twin-outcome__close"
              aria-label="결과 닫기"
              onClick={onDismiss}
            >
              ×
            </button>
          ) : null}
        </div>
      </header>
      {money ? (
        <p className="twin-outcome__amount">
          {formatMoney(result.totalValue, twin.valueSource)} →{' '}
          {formatMoney(result.projectedTotalValue, twin.valueSource)}
          <em className={toneClassForValue(result.changeValue)}>
            {' '}
            ({formatSignedInvestmentMoney(result.changeValue)})
          </em>
        </p>
      ) : null}
      <p className="twin-outcome__assumption">가정: {assumptions || '충격 없음'}</p>
      <ul className="twin-outcome__rows">
        {shown.map((row) => (
          <li key={row.id}>
            <span title={row.label}>{row.label}</span>
            <b>{signedPercent(row.scenarioShock)}</b>
            <em className={toneClassForValue(row.changeValue)}>
              {money
                ? formatSignedInvestmentMoney(row.changeValue)
                : `${signedPercent(row.contributionRate, 1)}p`}
            </em>
            <i
              className={row.changeValue < 0 ? 'is-down' : 'is-up'}
              style={{ '--w': `${Math.max(3, (Math.abs(row.changeValue) / maxChange) * 100)}%` }}
              aria-hidden="true"
            />
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? (
        <p className="twin-outcome__note">
          나머지 {rows.length - shown.length}종목은 영향이 더 작아요.
        </p>
      ) : null}
      <div className="twin-loss-grid">
        <div>
          <span>가장 많이 잃는 종목</span>
          <strong>{result.largestLossContributor?.label ?? '손실 없음'}</strong>
        </div>
        <div>
          <span>버텨 주는 종목</span>
          <strong>{result.defensiveAsset?.label ?? '버텨 주는 종목이 없어요'}</strong>
        </div>
      </div>
      <p className="twin-outcome__note">
        위험 점수 {result.riskScoreBefore} → {result.riskScoreAfter}. 정해 둔 충격을 그대로 적용한
        단순 계산이에요.
      </p>
    </section>
  );
}

function TwinOverview({ twin, activeResult, planner }) {
  const topPosition = [...(twin.weights ?? [])].sort(
    (left, right) => right.weight - left.weight,
  )[0];
  const topAsset = twin.assetClassWeights?.[0];
  const topRegion = twin.regionWeights?.[0];
  const riskScore = activeResult?.riskScoreAfter ?? twin.riskScore;
  // Second tile: what the last experiment did; until one runs, what the planner below projects.
  let change;
  if (activeResult?.type === 'rebalance') {
    change = {
      label: '리밸런싱 후',
      value: `위험 ${activeResult.riskScoreBefore} → ${activeResult.riskScoreAfter}`,
      tone: '',
    };
  } else if (activeResult?.type === 'stressTest') {
    change = {
      label: `충격 · ${activeResult.presetLabel}`,
      value: signedPercent(activeResult.returnRate, 1),
      tone: toneClassForValue(activeResult.returnRate),
    };
  } else if (activeResult) {
    change = {
      label: '시장 시나리오',
      value: signedPercent(activeResult.returnRate, 1),
      tone: toneClassForValue(activeResult.returnRate),
    };
  } else {
    change = {
      label: `${planner.duration} 뒤 예상`,
      value: formatInvestmentMoney(planner.value),
      tone: '',
    };
  }

  return (
    <section className="twin-overview">
      <div className="twin-overview-card">
        <span>현재 포트폴리오</span>
        <strong>{formatMoney(twin.totalValue, twin.valueSource)}</strong>
        <em>{twin.positionCount}개 종목</em>
      </div>
      <div className="twin-overview-card">
        <span>{change.label}</span>
        <strong className={change.tone}>{change.value}</strong>
      </div>
      <div className="twin-overview-card">
        <span>위험 점수</span>
        <strong>{riskScore}</strong>
        <div className="twin-meter">
          <i style={{ width: `${Math.min(100, Math.max(0, riskScore))}%` }} />
        </div>
      </div>
      <div className="twin-overview-card">
        <span>집중 포인트</span>
        <strong>{topPosition?.label ?? topAsset?.label ?? '대기'}</strong>
        <em>
          {topPosition ? `${(topPosition.weight * 100).toFixed(0)}%` : (topRegion?.label ?? '')}
        </em>
      </div>
    </section>
  );
}

const formatReturnInput = (value) => formatRateNumber(value);
const parseReturnInput = (text) => {
  const cleaned = String(text ?? '').replace(/[%,\s]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatMonthlyInput = (value) => {
  const numeric = Math.max(0, Math.round(Number(value ?? 0)));
  return numeric.toLocaleString('ko-KR');
};
const parseMonthlyInput = (text) => {
  const cleaned = String(text ?? '').replace(/[,₩원\s]/g, '');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : null;
};

const formatYearsInput = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '1';
  const rounded = Math.round(numeric * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
};
const parseYearsInput = (text) => {
  const cleaned = String(text ?? '').replace(/[년,\s]/g, '');
  if (!cleaned || cleaned === '.') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

function DigitalTwinPanel({
  items = [],
  timelineItems = [],
  positionValues = null,
  className = '',
  onPointerDown,
}) {
  const twin = useMemo(
    () => createPortfolioTwin(items, timelineItems, { positionValues }),
    [items, timelineItems, positionValues],
  );
  const investmentTwin = useMemo(() => createInvestmentTwin(twin), [twin]);
  const [scenario, setScenario] = useState({
    globalShock: '',
    usShock: '',
    techShock: '',
    goldCashShock: '',
    bondShock: '',
    reitShock: '',
  });
  const [targetWeights, setTargetWeights] = useState({
    stock: '',
    dividend: '',
    goldCash: '',
    reit: '',
    other: '',
  });
  const [future, setFuture] = useState({
    monthlyContribution: 300000,
    years: 5,
    annualReturnRate: 7,
  });
  const [scenarioResult, setScenarioResult] = useState(null);
  const [stressResult, setStressResult] = useState(null);
  const [rebalanceResult, setRebalanceResult] = useState(null);
  const [latestExperimentType, setLatestExperimentType] = useState(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const scenarioResultRef = useRef(null);
  const stressResultRef = useRef(null);
  const rebalanceResultRef = useRef(null);

  const portfolioSignature = useMemo(
    () => items.map((item) => item.id ?? item.code ?? item.label ?? '').join('|'),
    [items],
  );
  const prevSignatureRef = useRef(portfolioSignature);
  useEffect(() => {
    if (prevSignatureRef.current !== portfolioSignature) {
      prevSignatureRef.current = portfolioSignature;
      setScenarioResult(null);
      setStressResult(null);
      setRebalanceResult(null);
      setLatestExperimentType(null);
    }
  }, [portfolioSignature]);

  const hasScenarioInputs = Object.values(scenario).some((value) => String(value).trim());
  // A blank target counts as 0%, so only the buckets you care about need filling in.
  const hasAnyTargetInput = BUCKET_FIELDS.some(([key]) => String(targetWeights[key]).trim());
  const targetTotal = BUCKET_FIELDS.reduce(
    (sum, [key]) => sum + (Number(targetWeights[key]) || 0),
    0,
  );

  const resultByType = {
    marketScenario: scenarioResult,
    stressTest: stressResult,
    rebalance: rebalanceResult,
  };
  const activeResult =
    (latestExperimentType ? resultByType[latestExperimentType] : null) ??
    scenarioResult ??
    stressResult ??
    rebalanceResult ??
    null;
  const activeResultCount = [scenarioResult, stressResult, rebalanceResult].filter(Boolean).length;

  const scrollToRef = (ref) => {
    window.requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const runScenarioExperiment = () => {
    setScenarioResult(applyMarketScenario(twin, scenario));
    setLatestExperimentType('marketScenario');
    setAdvancedOpen(true);
    scrollToRef(scenarioResultRef);
  };

  const runStressExperiment = (presetKey) => {
    setStressResult(runStressTest(twin, presetKey));
    setLatestExperimentType('stressTest');
    setAdvancedOpen(true);
    scrollToRef(stressResultRef);
  };

  const runRebalanceExperiment = () => {
    setRebalanceResult(simulateRebalance(twin, targetWeights));
    setLatestExperimentType('rebalance');
    setAdvancedOpen(true);
    scrollToRef(rebalanceResultRef);
  };

  const monthsValue = Math.max(1, Math.round(Number(future.years ?? 1) * 12));

  const futureProjection = useMemo(
    () =>
      projectFutureInvestment(
        investmentTwin,
        future.monthlyContribution,
        monthsValue,
        future.annualReturnRate,
      ),
    [future.monthlyContribution, monthsValue, future.annualReturnRate, investmentTwin],
  );
  const selectedProjection = useMemo(
    () => findBaseProjection(futureProjection),
    [futureProjection],
  );
  const comparisonProjections = useMemo(
    () =>
      INVESTMENT_RETURN_PRESETS.map((preset) => {
        const projection = projectFutureInvestment(
          investmentTwin,
          future.monthlyContribution,
          monthsValue,
          preset.rate,
        );
        const baseProjection = findBaseProjection(projection);

        return {
          ...preset,
          projection: baseProjection,
        };
      }),
    [future.monthlyContribution, monthsValue, investmentTwin],
  );
  const returnProfile = resolveReturnProfile(future.annualReturnRate);
  const monthlyContribution = Math.max(0, Number(futureProjection?.monthlyContribution ?? 0));
  const investmentMonths = Math.max(1, Number(futureProjection?.months ?? 1));
  const totalContribution =
    selectedProjection?.contributions ?? monthlyContribution * investmentMonths;
  const projectionGain = selectedProjection?.gain ?? 0;
  const projectionReturnRate = selectedProjection?.returnRate ?? 0;
  const projectedValue =
    selectedProjection?.projectedValue ?? investmentTwin.totalValue + totalContribution;
  const hasStartingValue = investmentTwin.totalValue > 0;
  const formattedAnnualRate = formatRateNumber(
    futureProjection?.annualReturnRate ?? future.annualReturnRate,
  );
  const resultSentence = `${hasStartingValue ? '현재 포트폴리오에 ' : ''}매월 ${formatKoreanWonWithUnit(
    monthlyContribution,
  )}씩 ${formatDuration(investmentMonths)} 동안 연 ${formattedAnnualRate}%로 투자하면 예상 금액은 약 ${formatKoreanWonWithUnit(
    projectedValue,
  )}입니다.`;
  const lowProjection = futureProjection?.scenarios?.find(
    (candidate) => candidate.key === 'conservative',
  );
  const highProjection = futureProjection?.scenarios?.find(
    (candidate) => candidate.key === 'optimistic',
  );

  const setScenarioValue = (key, value) => {
    setScenario((current) => ({ ...current, [key]: value }));
  };
  const setTargetValue = (key, value) => {
    setTargetWeights((current) => ({ ...current, [key]: value }));
  };
  // Today's mix, rounded, as a starting point for the target weights.
  const fillCurrentMix = () => {
    const current = Object.fromEntries(BUCKET_FIELDS.map(([key]) => [key, 0]));
    twin.rebalanceBuckets.forEach(({ label, weight }) => {
      current[label] = Math.round(weight * 100);
    });
    setTargetWeights(
      Object.fromEntries(Object.entries(current).map(([key, value]) => [key, String(value)])),
    );
  };
  const setFutureValue = (key, value) => {
    setFuture((current) => ({ ...current, [key]: value }));
  };

  if (!items.length) {
    return (
      <aside className={`twin-panel ${className}`} onPointerDown={onPointerDown}>
        <div className="twin-panel__header">
          <span>투자 시뮬레이션</span>
          <strong>대기</strong>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`twin-panel ${className}`} onPointerDown={onPointerDown}>
      <div className="twin-panel__header">
        <span>투자 시뮬레이션</span>
        <strong>{twin.positionCount}개 종목</strong>
      </div>

      <TwinOverview
        twin={twin}
        activeResult={activeResult}
        planner={{ duration: formatDuration(investmentMonths), value: projectedValue }}
      />

      <section className="twin-section twin-section--planner">
        <div className="twin-planner-stack">
          <TwinRangeControl
            label="투자 성향"
            badge={returnProfile.label}
            value={future.annualReturnRate}
            sliderMin={0}
            sliderMax={20}
            snapStep={0.1}
            keyboardStep={0.5}
            inputMin={-20}
            inputMax={50}
            prefix="연"
            suffix="%"
            inputMode="decimal"
            formatInputValue={formatReturnInput}
            parseInputValue={parseReturnInput}
            ticks={RETURN_SLIDER_TICKS}
            onChange={(next) => setFutureValue('annualReturnRate', next)}
          />

          <TwinRangeControl
            label="월 투자금"
            badge={formatKoreanWonWithUnit(monthlyContribution)}
            value={future.monthlyContribution}
            sliderMin={0}
            sliderMax={3000000}
            snapStep={10000}
            keyboardStep={50000}
            inputMin={0}
            inputMax={100000000}
            suffix="원"
            inputMode="numeric"
            formatInputValue={formatMonthlyInput}
            parseInputValue={parseMonthlyInput}
            ticks={MONTHLY_SLIDER_TICKS}
            onChange={(next) => setFutureValue('monthlyContribution', next)}
          />

          <TwinRangeControl
            label="투자 기간"
            badge={formatDuration(investmentMonths)}
            value={future.years}
            sliderMin={1}
            sliderMax={30}
            snapStep={1}
            keyboardStep={1}
            inputMin={0.5}
            inputMax={50}
            suffix="년"
            inputMode="decimal"
            formatInputValue={formatYearsInput}
            parseInputValue={parseYearsInput}
            ticks={PERIOD_SLIDER_TICKS}
            onChange={(next) => setFutureValue('years', next)}
          />
        </div>

        <div className="twin-projection-card">
          <p className="twin-projection-sentence">{resultSentence}</p>
          <div className="twin-result-metrics">
            <div className="twin-metric-card">
              <span>총 납입금</span>
              <strong>{formatInvestmentMoney(totalContribution)}</strong>
            </div>
            <div className="twin-metric-card">
              <span>예상 수익</span>
              <strong className={toneClassForValue(projectionGain)}>
                {formatSignedInvestmentMoney(projectionGain)}
              </strong>
            </div>
            <div className="twin-metric-card">
              <span>{formatDuration(investmentMonths)} 누적 수익률</span>
              <strong className={toneClassForValue(projectionReturnRate)}>
                {formatPercentValue(projectionReturnRate)}
              </strong>
            </div>
            <div className="twin-metric-card">
              <span>예상 최종 금액</span>
              <strong>{formatInvestmentMoney(projectedValue)}</strong>
            </div>
          </div>
          {lowProjection && highProjection ? (
            <p className="twin-projection-range">
              연 {formatRateNumber(lowProjection.annualReturnRate)}%~
              {formatRateNumber(highProjection.annualReturnRate)}%로 달라지면 약{' '}
              {formatKoreanWonWithUnit(lowProjection.projectedValue)} ~{' '}
              {formatKoreanWonWithUnit(highProjection.projectedValue)}
            </p>
          ) : null}
          <p className="twin-disclaimer">
            정해 둔 수익률을 그대로 적용한 단순 계산이에요. 실제 수익은 이와 다를 수 있고, 수익을
            보장하지 않아요. 세금·수수료·물가는 반영하지 않았어요. 투자 권유가 아닙니다.
          </p>
        </div>
      </section>

      <section className="twin-section twin-section--compare">
        <div className="twin-section__title">
          <span>같은 조건 비교</span>
        </div>
        <div className="twin-comparison-grid">
          {comparisonProjections.map((scenarioItem) => (
            <button
              key={scenarioItem.key}
              type="button"
              className={`twin-comparison-card${Math.abs(Number(future.annualReturnRate) - scenarioItem.rate) < 0.05 ? ' is-active' : ''}`}
              onClick={() => setFutureValue('annualReturnRate', scenarioItem.rate)}
            >
              <span>
                {scenarioItem.scenarioLabel} · 연 {scenarioItem.rate}%
              </span>
              <strong>{formatInvestmentMoney(scenarioItem.projection?.projectedValue ?? 0)}</strong>
              <em className={toneClassForValue(scenarioItem.projection?.gain)}>
                예상 수익 {formatSignedInvestmentMoney(scenarioItem.projection?.gain ?? 0)}
              </em>
            </button>
          ))}
        </div>
      </section>

      <details
        className="twin-advanced"
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
      >
        <summary>
          <span>고급 실험</span>
          <em>
            {activeResultCount
              ? `결과 ${activeResultCount}개 보는 중`
              : '시장 시나리오, 충격 테스트, 리밸런싱'}
          </em>
        </summary>

        <section className="twin-section">
          <div className="twin-section__title">
            <span>시장 시나리오</span>
            <strong>{formatMoney(twin.totalValue, twin.valueSource)}</strong>
          </div>
          <div className="twin-scenario-grid">
            <NumberInput
              label="전체 시장"
              value={scenario.globalShock}
              placeholder={SCENARIO_PLACEHOLDERS.globalShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('globalShock', value)}
            />
            <NumberInput
              label="미국 자산"
              value={scenario.usShock}
              placeholder={SCENARIO_PLACEHOLDERS.usShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('usShock', value)}
            />
            <NumberInput
              label="기술주"
              value={scenario.techShock}
              placeholder={SCENARIO_PLACEHOLDERS.techShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('techShock', value)}
            />
            <NumberInput
              label="금/현금"
              value={scenario.goldCashShock}
              placeholder={SCENARIO_PLACEHOLDERS.goldCashShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('goldCashShock', value)}
            />
            <NumberInput
              label="채권"
              value={scenario.bondShock}
              placeholder={SCENARIO_PLACEHOLDERS.bondShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('bondShock', value)}
            />
            <NumberInput
              label="리츠"
              value={scenario.reitShock}
              placeholder={SCENARIO_PLACEHOLDERS.reitShock}
              min={-95}
              max={200}
              onChange={(value) => setScenarioValue('reitShock', value)}
            />
          </div>
          <button
            type="button"
            className="twin-action"
            disabled={!hasScenarioInputs}
            onClick={runScenarioExperiment}
          >
            시나리오 적용
          </button>
          {scenarioResult ? (
            <ExperimentResult
              result={scenarioResult}
              twin={twin}
              resultRef={scenarioResultRef}
              title="시장 시나리오 결과"
              onDismiss={() => setScenarioResult(null)}
            />
          ) : null}
        </section>

        <section className="twin-section">
          <div className="twin-section__title">
            <span>충격 테스트</span>
            <strong>누르면 바로 계산해요</strong>
          </div>
          <div className="twin-preset-row">
            {STRESS_PRESETS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`twin-chip${stressResult?.preset === key ? ' is-active' : ''}`}
                aria-pressed={stressResult?.preset === key}
                onClick={() => runStressExperiment(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {stressResult ? (
            <ExperimentResult
              result={stressResult}
              twin={twin}
              resultRef={stressResultRef}
              title={`충격 테스트 · ${stressResult.presetLabel}`}
              onDismiss={() => setStressResult(null)}
            />
          ) : null}
        </section>

        <section className="twin-section">
          <div className="twin-section__title">
            <span>리밸런싱 실험</span>
            <strong>목표 비중 {targetTotal}%</strong>
          </div>
          <div className="twin-scenario-grid twin-scenario-grid--compact">
            {BUCKET_FIELDS.map(([key, label]) => (
              <NumberInput
                key={key}
                label={label}
                value={targetWeights[key]}
                placeholder={TARGET_PLACEHOLDERS[key]}
                min={0}
                max={100}
                onChange={(value) => setTargetValue(key, value)}
              />
            ))}
          </div>
          <p className="twin-hint">
            비워 둔 칸은 0%로 봐요.
            {hasAnyTargetInput && targetTotal !== 100
              ? ' 합계가 100%가 아니면 비율로 환산해서 비교해요.'
              : ''}
          </p>
          <div className="twin-action-row">
            <button type="button" className="twin-chip" onClick={fillCurrentMix}>
              현재 비중으로 채우기
            </button>
            <button
              type="button"
              className="twin-action"
              disabled={!hasAnyTargetInput || targetTotal <= 0}
              onClick={runRebalanceExperiment}
            >
              목표 비중 비교
            </button>
          </div>
          {rebalanceResult ? (
            <ExperimentResult
              result={rebalanceResult}
              twin={twin}
              resultRef={rebalanceResultRef}
              title="리밸런싱 결과"
              onDismiss={() => setRebalanceResult(null)}
            />
          ) : null}
        </section>
      </details>
    </aside>
  );
}

export default memo(DigitalTwinPanel);
