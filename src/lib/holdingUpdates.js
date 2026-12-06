// How outside data (live quotes, looked-up company profiles) is written onto a user's holdings.
//
// A portfolio entry has two lists with different jobs:
//   - items:         what is held now. Live quotes belong here.
//   - timelineItems: what the user's file or form recorded, per date. Nothing fetched later may
//                    change a number in it — a quote refresh that wrote into it replaced every
//                    month-end 수익률 with today's day change, and the autosave kept that.
import { formatMarketChange, formatMarketChangePercent, formatMarketPrice, formatMarketTime } from './liveMarketData.js';
import { resolveHoldingPosition } from './portfolioAnalyticsSummary.js';
import { isBusinessDescription } from './securityKnowledge.js';
import { resolveMarketDisplayName } from './toolDrawerShared.js';
import { normalizeDisplayKey, resolveHoldingGroupKey } from '../utils/holdings.js';

export const LIVE_QUOTE_ITEM_KEYS = [
  'marketPrice',
  'marketCurrency',
  'currency',
  'marketUpdatedAt',
  'marketSource',
  'quoteSource',
  'latestPrice',
  'marketChange',
  'marketChangePercent',
];

// The day change gets a label of its own. It used to be written as '등락률', which several readers
// (and the label matcher) treat as the holding's return.
export const DAY_CHANGE_LABEL = '전일 대비율';

const LIVE_QUOTE_FIELD_LABELS = ['현재가', '전일대비', DAY_CHANGE_LABEL, '시세시각', '시세출처', '상장 시장'];

const NAME_KEYS = ['label', 'name', 'companyName', 'stockName'];

// Only identity columns are matched by alias (a quote's '종목 티커' replaces a CSV '종목코드').
// Everything else is replaced only under exactly the same label.
const IDENTITY_LABEL_ALIASES = [
  ['종목 티커', '종목코드', '티커', 'ticker', 'symbol', 'stockCode', 'securityCode'],
  ['종목명', '자산명', '상품명', 'name', 'security', 'securityName', 'assetName', 'productName', 'company'],
  ['통화', 'currency', 'fx', 'quotedCurrency'],
].map((group) => group.map(normalizeDisplayKey));

function labelKeys(label) {
  const key = normalizeDisplayKey(label);
  return IDENTITY_LABEL_ALIASES.find((group) => group.includes(key)) ?? [key];
}

function upsertField(fields, label, value, aliases = labelKeys(label)) {
  const cleanValue = String(value ?? '').trim();
  const nextFields = Array.isArray(fields) ? [...fields] : [];
  if (!cleanValue) {
    return nextFields;
  }

  const index = nextFields.findIndex((field) => aliases.includes(normalizeDisplayKey(field?.label)));
  if (index >= 0) {
    nextFields[index] = { label, value: cleanValue };
  } else {
    nextFields.push({ label, value: cleanValue });
  }
  return nextFields;
}

function withoutFields(fields, labels) {
  const keys = new Set(labels.map(normalizeDisplayKey));
  return (Array.isArray(fields) ? fields : []).filter((field) => !keys.has(normalizeDisplayKey(field?.label)));
}

function readField(item, labels) {
  const keys = labels.map(normalizeDisplayKey);
  const field = (item?.fields ?? []).find((candidate) => keys.includes(normalizeDisplayKey(candidate?.label)));
  return String(field?.value ?? '').trim();
}

export function applyLiveQuoteFields(item, quote) {
  const displayName =
    resolveMarketDisplayName(quote) || item?.stockName || item?.name || item?.label;
  const symbol = String(quote.symbol ?? item?.ticker ?? item?.stockCode ?? item?.code ?? '').trim();
  const marketPrice = formatMarketPrice(quote.latestPrice, quote.currency);
  const marketUpdatedAt = formatMarketTime(quote.updatedAt, 'ko');
  let fields = Array.isArray(item?.fields) ? [...item.fields] : [];

  fields = upsertField(fields, '종목 티커', symbol);
  fields = upsertField(fields, '종목명', displayName);
  fields = upsertField(fields, '현재가', marketPrice);
  fields = upsertField(fields, '전일대비', formatMarketChange(quote.change));
  fields = upsertField(fields, DAY_CHANGE_LABEL, formatMarketChangePercent(quote.changePercent));
  fields = upsertField(fields, '통화', quote.currency || 'KRW');
  fields = upsertField(fields, '시세시각', marketUpdatedAt);
  fields = upsertField(fields, '시세출처', quote.source);
  fields = upsertField(fields, '상장 시장', quote.exchangeName);

  return {
    ...item,
    label: displayName || item.label,
    name: displayName || item.name,
    companyName: displayName || item.companyName,
    stockName: displayName || item.stockName,
    stockCode: symbol || item.stockCode,
    ticker: symbol || item.ticker,
    code: symbol || item.code,
    marketPrice,
    marketCurrency: quote.currency || item.marketCurrency || 'KRW',
    currency: quote.currency || item.currency || 'KRW',
    marketUpdatedAt,
    marketSource: quote.source,
    quoteSource: quote.source,
    latestPrice: quote.latestPrice,
    marketChange: quote.change,
    marketChangePercent: quote.changePercent,
    fields,
    metadataSourceByField: {
      ...(item.metadataSourceByField ?? {}),
      stockName: 'live-market',
      stockCode: 'live-market',
      ticker: 'live-market',
      marketPrice: 'live-market',
      currency: 'live-market',
    },
  };
}

// A holding rebuilt from its history rows (after adding, editing or removing something) has no
// quote yet. Hand it the one the same holding already had, so unrelated prices don't blink away.
export function carryOverLiveQuotes(nextItems, previousItems, identityKey, finalize = (item) => item) {
  const previousByKey = new Map(
    (previousItems ?? [])
      .filter((item) => Number(item?.latestPrice) > 0)
      .map((item) => [identityKey(item), item]),
  );

  return (nextItems ?? []).map((item) => {
    const previous = previousByKey.get(identityKey(item));
    if (!previous || Number(item?.latestPrice) > 0) {
      return item;
    }

    const next = { ...item };
    LIVE_QUOTE_ITEM_KEYS.forEach((key) => {
      if (previous[key] !== undefined && previous[key] !== null && previous[key] !== '') {
        next[key] = previous[key];
      }
    });
    NAME_KEYS.forEach((key) => {
      if (String(previous[key] ?? '').trim()) {
        next[key] = previous[key];
      }
    });
    ['종목명', ...LIVE_QUOTE_FIELD_LABELS].forEach((label) => {
      next.fields = upsertField(next.fields, label, readField(previous, [label]));
    });
    next.metadataSourceByField = { ...(item.metadataSourceByField ?? {}), marketPrice: 'live-market' };
    return finalize(next);
  });
}

const MARKET_VALUE_LABELS = ['평가금액', '평가액', '현재가치', '보유금액', 'marketValue', 'currentValue', 'evaluationAmount', 'valuation'];
const PROFIT_LABELS = ['평가손익', '손익', '손익금액', '손익금', '수익금', 'profitLoss', 'gainLoss', 'pnl', 'profit'];
const RETURN_LABELS = ['수익률', '수익율', 'return', 'returnRate'];

function roundAmount(value, currency) {
  return currency === 'KRW' ? Math.round(value) : Math.round(value * 100) / 100;
}

// Turns a current holding into a history row: what it was worth at the quote it carries, written
// as ordinary recorded fields, with no live-quote markers left for a reader to mistake.
export function toRecordedSnapshot(item) {
  if (!(Number(item?.latestPrice) > 0)) {
    return item;
  }

  const position = resolveHoldingPosition(item, { baseCurrency: 'KRW' });
  let fields = withoutFields(item.fields, [...PROFIT_LABELS, '전일대비', DAY_CHANGE_LABEL, '시세시각', '시세출처']);
  if (Number.isFinite(position.nativeMarketValue)) {
    fields = upsertField(
      fields,
      '평가금액',
      roundAmount(position.nativeMarketValue, position.nativeCurrency),
      MARKET_VALUE_LABELS.map(normalizeDisplayKey),
    );
  }
  fields = upsertField(fields, '수익률', item.detail, RETURN_LABELS.map(normalizeDisplayKey));

  const snapshot = { ...item, fields };
  LIVE_QUOTE_ITEM_KEYS.filter((key) => key !== 'currency' && key !== 'marketCurrency').forEach((key) => {
    delete snapshot[key];
  });
  const sources = { ...(item.metadataSourceByField ?? {}) };
  delete sources.marketPrice;
  snapshot.metadataSourceByField = sources;
  return snapshot;
}

function formatPercentText(value) {
  const text = value.toFixed(2).replace(/\.?0+$/, '');
  return `${value > 0 ? '+' : ''}${text}%`;
}

// Repairs rows saved by the old quote refresh: it replaced the recorded 수익률 column with today's
// day change ('등락률') and stamped today's price on past dates. 평가금액 was left alone, so the
// recorded return can be rebuilt from 평가금액 ÷ (매수가 × 수량). Where that isn't possible the
// wrong numbers are removed rather than kept.
export function repairQuoteOverwrittenRow(row) {
  const isDamaged =
    row?.metadataSourceByField?.marketPrice === 'live-market' &&
    readField(row, ['등락률']) &&
    !readField(row, RETURN_LABELS);
  if (!isDamaged) {
    return row;
  }

  const number = (labels) => Number(readField(row, labels).replace(/[^0-9.-]/g, '') || NaN);
  const marketValue = number(MARKET_VALUE_LABELS);
  const cost = number(['매수가', '매입가', 'buyPrice']) * number(['보유수량', '수량', 'shares', 'quantity']);
  const purchaseCurrency = String(row.purchaseCurrency || readField(row, ['매수통화']) || '').toUpperCase();
  const currency = String(readField(row, ['통화', 'currency']) || row.currency || '').toUpperCase();
  const sameCurrency = !purchaseCurrency || purchaseCurrency === currency;
  const returnText =
    sameCurrency && marketValue > 0 && cost > 0 ? formatPercentText((marketValue / cost - 1) * 100) : '';

  let fields = withoutFields(row.fields, ['현재가', '전일대비', '등락률', '시세시각', '시세출처']);
  fields = upsertField(fields, '수익률', returnText);
  const repaired = { ...row, fields, detail: returnText };
  LIVE_QUOTE_ITEM_KEYS.filter((key) => key !== 'currency' && key !== 'marketCurrency').forEach((key) => {
    delete repaired[key];
  });
  const sources = { ...row.metadataSourceByField };
  delete sources.marketPrice;
  repaired.metadataSourceByField = sources;
  return repaired;
}

export function repairStoredRows(rows) {
  return Array.isArray(rows) ? rows.map((row) => repairMismatchedProfileRow(repairQuoteOverwrittenRow(row))) : rows;
}

const PROFILE_FIELDS = [
  { label: '투자 지역', key: 'region' },
  { label: '분야', key: 'sector' },
  { label: '투자 스타일', key: 'style' },
  { label: '위험 등급', key: 'risk' },
  { label: '자산 구분', key: 'assetClass' },
  { label: '종목 설명' },
  { label: '상장 시장' },
  { label: '증권 유형' },
];
const CODE_KEYS = ['ticker', 'code', 'stockCode'];

function mergeProfile(current, enriched) {
  const next = { ...current, fields: Array.isArray(current.fields) ? [...current.fields] : [] };
  const sources = { ...(current.metadataSourceByField ?? {}) };

  PROFILE_FIELDS.forEach(({ label, key }) => {
    // What the user's own file said stays.
    if (key && sources[key] === 'provided' && String(current[key] ?? '').trim()) {
      return;
    }
    if (key && String(enriched[key] ?? '').trim()) {
      next[key] = enriched[key];
      if (enriched.metadataSourceByField?.[key]) {
        sources[key] = enriched.metadataSourceByField[key];
      }
    }
    next.fields = upsertField(next.fields, label, readField(enriched, [label]));
  });

  // A looked-up name or ticker only fills a gap; it never renames a holding. A "name" that is just
  // the ticker counts as a gap.
  // Case matters here: "Gap" is a name, "GAP" a ticker.
  const codes = CODE_KEYS.map((key) => String(current[key] ?? '').trim()).filter(Boolean);
  NAME_KEYS.forEach((key) => {
    const value = String(current[key] ?? '').trim();
    if ((!value || codes.includes(value)) && String(enriched[key] ?? '').trim()) {
      next[key] = enriched[key];
    }
  });
  CODE_KEYS.forEach((key) => {
    if (!String(current[key] ?? '').trim() && String(enriched[key] ?? '').trim()) {
      next[key] = enriched[key];
    }
  });
  ['종목 티커', '종목명'].forEach((label) => {
    const aliases = labelKeys(label);
    if (!next.fields.some((field) => aliases.includes(normalizeDisplayKey(field?.label)))) {
      next.fields = upsertField(next.fields, label, readField(enriched, [label]));
    }
  });

  if (enriched.metadataSource) {
    next.metadataSource = enriched.metadataSource;
  }
  next.metadataSourceByField = sources;
  return next;
}

// Copies looked-up company profile data (region, sector, description...) onto rows of the same
// security. `seedItems[i]` is the row that was sent to produce `enrichedItems[i]`. Rows carry
// their own dates and amounts, and none of those are copied between them.
export function mergeSecurityMetadataItems(baseItems, enrichedItems, seedItems, keyOf) {
  if (!Array.isArray(baseItems) || !Array.isArray(enrichedItems) || !enrichedItems.length) {
    return baseItems;
  }

  const enrichedByKey = new Map();
  enrichedItems.forEach((enriched, index) => {
    if (!enriched) {
      return;
    }
    [keyOf(seedItems?.[index] ?? enriched), keyOf(enriched)].forEach((key) => {
      if (key && !enrichedByKey.has(key)) {
        enrichedByKey.set(key, enriched);
      }
    });
  });

  return baseItems.map((item) => {
    const enriched = enrichedByKey.get(keyOf(item));
    return enriched ? mergeProfile(item, enriched) : item;
  });
}

const SHARE_LABELS = ['보유수량', '수량', 'shares', 'quantity'];
const BUY_PRICE_LABELS = ['매수가', '매입가', 'buyPrice'];

function readNumber(item, labels) {
  return Number(readField(item, labels).replace(/[^0-9.-]/g, '') || NaN);
}

function renameHolding(row, source) {
  let fields = upsertField(row.fields, '종목명', source.stockName);
  fields = upsertField(fields, '종목 티커', source.ticker);
  return {
    ...row,
    label: source.stockName,
    name: source.stockName,
    companyName: source.stockName,
    stockName: source.stockName,
    stockCode: source.ticker || row.stockCode,
    ticker: source.ticker || row.ticker,
    code: source.ticker || row.code,
    fields,
  };
}

// Applies the edit form to the history. The form edits one row (the latest for that holding);
// that row keeps its recorded valuation, scaled if the quantity changed, and a corrected name or
// ticker follows the holding through its other rows so the old one doesn't linger as a second
// holding. `edited` is the row built from the form, already carrying the original row's date.
export function applyHoldingEdit(rows, targetIndex, edited) {
  const previous = rows[targetIndex];
  const previousKey = resolveHoldingGroupKey(previous, targetIndex);
  const sameSecurity = previousKey === resolveHoldingGroupKey(edited, targetIndex);
  const renamed =
    !sameSecurity ||
    normalizeDisplayKey(readField(previous, ['종목명', 'name'])) !==
      normalizeDisplayKey(readField(edited, ['종목명', 'name']));

  let fields = [...(edited.fields ?? [])];
  const next = { ...edited };
  const previousValue = readNumber(previous, MARKET_VALUE_LABELS);
  const previousShares = readNumber(previous, SHARE_LABELS);
  const nextShares = readNumber(edited, SHARE_LABELS);
  const currency = String(readField(edited, ['통화']) || readField(previous, ['통화', 'currency']) || previous.currency || '').toUpperCase();
  fields = upsertField(fields, '통화', currency);
  next.currency = next.currency || currency;

  if (previousValue > 0 && previousShares > 0 && nextShares > 0) {
    const value = roundAmount((previousValue * nextShares) / previousShares, currency);
    fields = upsertField(fields, '평가금액', value, MARKET_VALUE_LABELS.map(normalizeDisplayKey));
  }

  // A corrected cost with an untouched return field: the same valuation against the new cost.
  const previousCost = readNumber(previous, BUY_PRICE_LABELS);
  const nextCost = readNumber(edited, BUY_PRICE_LABELS);
  const previousReturn = readNumber(previous, RETURN_LABELS);
  const previousCurrency = String(previous.purchaseCurrency || readField(previous, ['매수통화']) || currency).toUpperCase();
  const nextCurrency = String(edited.purchaseCurrency || currency).toUpperCase();
  if (
    previousReturn === readNumber(edited, RETURN_LABELS) &&
    previousCost > 0 &&
    nextCost > 0 &&
    previousCost !== nextCost &&
    previousCurrency === nextCurrency
  ) {
    const returnText = formatPercentText(((1 + previousReturn / 100) * (previousCost / nextCost) - 1) * 100);
    fields = upsertField(fields, '수익률', returnText);
    next.detail = returnText;
    next.return = returnText;
  }

  if (sameSecurity) {
    const sources = { ...(next.metadataSourceByField ?? {}) };
    PROFILE_FIELDS.forEach(({ label, key }) => {
      if (!readField({ fields }, [label])) {
        fields = upsertField(fields, label, readField(previous, [label]));
      }
      if (key && !String(next[key] ?? '').trim() && String(previous[key] ?? '').trim()) {
        next[key] = previous[key];
        if (previous.metadataSourceByField?.[key]) {
          sources[key] = previous.metadataSourceByField[key];
        }
      }
    });
    next.metadataSourceByField = sources;
  }
  next.fields = fields;

  return rows.map((row, index) => {
    if (index === targetIndex) {
      return next;
    }
    return renamed && resolveHoldingGroupKey(row, index) === previousKey ? renameHolding(row, next) : row;
  });
}

function validIndexes(values, length) {
  return (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((index) => Number.isInteger(index) && index >= 0 && index < length);
}

const DATE_LABELS = ['날짜', '일자', '기준일', '기준일자', '평가일', '평가일자', '조회일', '조회일자', 'date', 'asOfDate', 'valuationDate', 'snapshotDate'];

function readRowDate(row) {
  const text = String(row?.dailySnapshotDate || row?.recordedAt || readField(row, DATE_LABELS));
  const match = text.match(/(\d{4})\D{0,2}(\d{1,2})\D{0,2}(\d{1,2})/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : '';
}

// Which history row an edit applies to. Imported rows have no id, and the position of a holding in
// the on-screen list says nothing about its position in the history, so without an id this takes
// the latest dated row among the ones that make up the holding.
export function findEditedRowIndex(rows, { itemId, itemIndex, itemIndexes } = {}) {
  const byId = itemId ? rows.findIndex((row) => row.id === itemId) : -1;
  if (byId >= 0) {
    return byId;
  }

  const candidates = validIndexes(itemIndexes, rows.length);
  if (!candidates.length) {
    return validIndexes([itemIndex], rows.length)[0] ?? -1;
  }
  return candidates.reduce((best, index) => (readRowDate(rows[index]) >= readRowDate(rows[best]) ? index : best));
}

// Every row of a holding goes, whether it is known by id (daily snapshots) or only by position
// (imported rows).
export function removeHoldingRows(rows, { itemId, itemIds, itemIndex, itemIndexes } = {}) {
  const ids = new Set(
    (Array.isArray(itemIds) && itemIds.length ? itemIds : [itemId])
      .map((id) => String(id ?? '').trim())
      .filter(Boolean),
  );
  let indexes = validIndexes(itemIndexes, rows.length);
  if (!indexes.length && !ids.size) {
    indexes = validIndexes([itemIndex], rows.length);
  }
  const positions = new Set(indexes);

  return rows.filter((row, index) => !positions.has(index) && !ids.has(String(row?.id ?? '').trim()));
}

const ACCOUNT_KEYS = ['accountType', 'accountName'];
const ACCOUNT_FIELD_LABELS = ['포트폴리오 유형', '포트폴리오명', '계좌유형', '계좌명', 'accountType', 'accountName'];

function withAccountName(row, accountName) {
  const name = String(accountName ?? '').trim();
  if (!name) {
    return row;
  }
  const next = { ...row, accountName: name };
  ACCOUNT_KEYS.forEach((key) => {
    if (key in next) {
      next[key] = name;
    }
  });
  if (Array.isArray(row.fields)) {
    const labels = ACCOUNT_FIELD_LABELS.map(normalizeDisplayKey);
    next.fields = row.fields.map((field) =>
      labels.includes(normalizeDisplayKey(field?.label)) ? { ...field, value: name } : field,
    );
  }
  return next;
}

// Moving a holding takes every recorded row of it — its whole history, not just today's — out of
// one portfolio and into another. A move built from "delete, then add one new row" lost all the
// dated rows, and so the holding's return history.
export function moveHoldingRows(sourceRows, targetRows, selector, targetAccountName) {
  const remaining = removeHoldingRows(sourceRows, selector);
  const moved = sourceRows.filter((row) => !remaining.includes(row));
  const takenIds = new Set(targetRows.map((row) => String(row?.id ?? '').trim()).filter(Boolean));
  const occupied = new Set(
    targetRows.map((row, index) => `${resolveHoldingGroupKey(row, index)}|${readRowDate(row)}`),
  );

  const incoming = [];
  moved.forEach((row, index) => {
    // The same holding on the same date already in the target: keep what is there, not two rows.
    if (occupied.has(`${resolveHoldingGroupKey(row, index)}|${readRowDate(row)}`)) {
      return;
    }
    const placed = withAccountName(row, targetAccountName);
    if (placed.id && takenIds.has(String(placed.id).trim())) {
      const { id: _dropped, ...withoutId } = placed;
      incoming.push(withoutId);
      return;
    }
    incoming.push(placed);
  });

  return { sourceRows: remaining, targetRows: [...targetRows, ...incoming], movedCount: moved.length };
}

const NOT_A_SECURITY_PATTERN =
  /\b(commune|short story|novel|film|album|song|village|town|city|river|given name|family name|surname|disambiguation|genus|species|painting)\b|코뮌|소설|영화|음반|노래|마을|성씨|동음이의/i;

// Undoes a saved lookup that matched something other than the security (a place, a story...): the
// looked-up profile goes, and the name returns to what the row was labelled, else the ticker.
export function repairMismatchedProfileRow(row) {
  const description = readField(row, ['종목 설명']);
  if (
    row?.metadataSource !== 'wikidata' ||
    !NOT_A_SECURITY_PATTERN.test(description) ||
    isBusinessDescription(description)
  ) {
    return row;
  }

  const ticker = String(row.ticker || row.code || readField(row, ['종목 티커', '종목코드']) || '').trim();
  const label = String(row.label ?? '').trim();
  const name = label && label !== String(row.name ?? '').trim() ? label : ticker || label;
  const sources = { ...(row.metadataSourceByField ?? {}) };
  const removed = ['종목 설명', '증권 유형', '상장 시장'];
  const repaired = { ...row, metadataSource: 'raw' };
  PROFILE_FIELDS.forEach(({ label: fieldLabel, key }) => {
    if (key && sources[key] === 'wikidata') {
      repaired[key] = '';
      delete sources[key];
      removed.push(fieldLabel);
    }
  });
  repaired.fields = withoutFields(row.fields, removed);

  return {
    ...(name ? renameHolding(repaired, { stockName: name, ticker }) : repaired),
    metadataSourceByField: sources,
  };
}
