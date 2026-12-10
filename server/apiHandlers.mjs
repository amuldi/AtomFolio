import { ingestPortfolioText } from './portfolioIngestion.mjs';
import {
  enrichSecurityIdentifiers,
  enrichSecurityItems,
  getSecurityEnrichmentCacheStats,
} from './securityEnrichment.mjs';
import { searchMarketSymbolSuggestions } from '../src/lib/liveMarketData.js';
import { fetchCompanyFinancialsFromProviders } from '../src/lib/companyFinancials.js';
import { enrichWithOgImages, fetchMarketNewsFromProviders, uniqueNewsItems } from '../src/lib/marketNews.js';
import {
  isFinnhubConfigured,
  fetchFinnhubGeneralNews,
  fetchFinnhubCompanyNewsForSymbols,
} from './finnhubNews.mjs';
import { getMarketNewsWithCache } from './newsCache.mjs';
import { archiveNewsItems, mergeLiveAndArchivedNews, readArchivedNews } from './newsArchive.mjs';
import {
  claimGuestWorkspaceForUser,
  createPortfolio,
  deletePortfolio,
  getPortfolio,
  getPortfolioStoreStatus,
  getWorkspaceVersion,
  listImportHistory,
  listPortfolios,
  saveImportHistory,
  updatePortfolio,
} from './portfolioStore.mjs';
import {
  issueDeviceTokenForUser,
  revokeDeviceTokensForUser,
} from './deviceTokens.mjs';
import {
  getOperationalEventStats,
  recordOperationalEvent,
} from './operationalEvents.mjs';
import { checkRateLimit } from './rateLimit.mjs';
import { getProductionReadiness } from './productionReadiness.mjs';
import { fetchGuruQuotes, normalizeSince } from './guruQuotes.mjs';
import {
  DartNotConfiguredError,
  fetchKoreanFinancials,
  fetchKoreanProfile,
  searchKoreanCompanies,
} from './dartFilings.mjs';
import {
  SecNotConfiguredError,
  fetchBuzzProfile,
  fetchEtfProfile,
  fetchSecProfile,
  matchCuratedSecEntities,
  normalizeCik,
  searchSecEntities,
} from './secFilings.mjs';
import {
  getLiveMarketDataWithCache,
  getMarketDataCacheStats,
} from './marketDataCache.mjs';
import { requestErrorStatus } from './requestBody.mjs';

const RATE_LIMITS = {
  'market-live': { limit: 30 },
  'market-search': { limit: 30 },
  'market-news': { limit: 30 },
  'market-financials': { limit: 30 },
  // Each profile can fan out to ~20 SEC requests on a cold cache; SEC's own cap is 10/s per IP.
  'gurus-search': { limit: 30 },
  'gurus-profile': { limit: 12 },
  'gurus-quotes': { limit: 30 },
  'security-enrich': { limit: 10 },
  'portfolio-ingest': { limit: 10 },
};

function enforceRateLimit(bucket, clientKey, sendJson) {
  const config = RATE_LIMITS[bucket];
  if (!config) {
    return true;
  }

  const result = checkRateLimit({ bucket, clientKey, limit: config.limit });
  if (result.ok) {
    return true;
  }

  recordOperationalEvent({
    level: 'warn',
    area: 'rate-limit',
    code: `${bucket}-rate-limited`,
    message: `Rate limit exceeded for ${bucket}.`,
    metadata: { retryAfterSeconds: result.retryAfterSeconds },
  });
  sendJson(
    429,
    {
      error: 'Too many requests. Retry shortly.',
      code: 'rate-limited',
      retryAfterSeconds: result.retryAfterSeconds,
    },
    { 'Retry-After': String(result.retryAfterSeconds) },
  );
  return false;
}

const MAX_FILE_NAME_LENGTH = 180;
const MAX_PORTFOLIO_ITEMS = 5000;
const MAX_TIMELINE_ITEMS = 20000;
const MAX_SECURITY_ENRICH_ITEMS = 500;
const MAX_IDENTIFIER_COUNT = 500;
const MAX_IMPORT_FIELD_BYTES = 256 * 1024;

function queryValue(query, ...keys) {
  for (const key of keys) {
    if (typeof query?.get === 'function') {
      const value = query.get(key);
      if (value != null) {
        return value;
      }
      continue;
    }

    const value = query?.[key];
    if (Array.isArray(value)) {
      if (value[0] != null) {
        return value[0];
      }
      continue;
    }
    if (value != null) {
      return value;
    }
  }

  return '';
}

function cleanQueryText(value, maxLength = 120) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function jsonByteLength(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
  } catch {
    return Infinity;
  }
}

function validateArrayLimit(value, fieldName, maxLength) {
  if (value == null) {
    return null;
  }

  if (!Array.isArray(value)) {
    return `${fieldName} must be an array.`;
  }

  if (value.length > maxLength) {
    return `${fieldName} is limited to ${maxLength} entries.`;
  }

  return null;
}

function validatePortfolioPayload(input) {
  if (!isPlainObject(input)) {
    return 'Portfolio payload must be an object.';
  }

  if (input.id != null && String(input.id).length > 120) {
    return 'Portfolio id is too long.';
  }

  if (input.fileName != null && String(input.fileName).length > MAX_FILE_NAME_LENGTH) {
    return 'Portfolio fileName is too long.';
  }

  return (
    validateArrayLimit(input.items, 'items', MAX_PORTFOLIO_ITEMS) ??
    validateArrayLimit(input.timelineItems, 'timelineItems', MAX_TIMELINE_ITEMS)
  );
}

function validateImportPayload(input) {
  if (!isPlainObject(input)) {
    return 'Import payload must be an object.';
  }

  if (input.id != null && String(input.id).length > 120) {
    return 'Import id is too long.';
  }

  if (input.fileName != null && String(input.fileName).length > MAX_FILE_NAME_LENGTH) {
    return 'Import fileName is too long.';
  }

  if (jsonByteLength(input.parserDiagnostics) > MAX_IMPORT_FIELD_BYTES) {
    return 'parserDiagnostics is too large.';
  }

  if (jsonByteLength(input.agentReview) > MAX_IMPORT_FIELD_BYTES) {
    return 'agentReview is too large.';
  }

  return null;
}

function sendMethodNotAllowed(sendJson) {
  sendJson(405, { error: 'Method not allowed.' });
}

function errorMessage(error, fallbackMessage) {
  return error instanceof Error ? error.message : fallbackMessage;
}

function recordApiError(area, code, error, metadata = {}) {
  recordOperationalEvent({
    level: 'error',
    area,
    code,
    message: errorMessage(error, 'Request failed.'),
    metadata,
  });
}

function sendProviderError(sendJson, error, fallbackMessage, code = 'provider-error') {
  recordApiError('provider', code, error);
  sendJson(502, {
    error: errorMessage(error, fallbackMessage),
  });
}

export async function handleHealthRequest({ method, query, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  sendJson(200, {
    // `ok` reflects basic liveness only (the endpoint itself responded) — it intentionally does
    // NOT flip to false when production-readiness finds a problem, so uptime/monitoring pings
    // against this endpoint don't start treating "Postgres isn't configured yet" as "the service
    // is down". Use `readiness.level`/`readiness.errors` for that signal instead.
    ok: true,
    generatedAt: new Date().toISOString(),
    uptimeSeconds:
      typeof process !== 'undefined' && typeof process.uptime === 'function'
        ? Math.round(process.uptime())
        : null,
    portfolioStore: getPortfolioStoreStatus(),
    securityEnrichment: getSecurityEnrichmentCacheStats(),
    marketDataCache: getMarketDataCacheStats(),
    operationalEvents: getOperationalEventStats({
      includeRecent: queryValue(query, 'details') === 'events',
    }),
    // Auth/database/rate-limit production-readiness — see server/productionReadiness.mjs and
    // docs/production-readiness.md. Always present so both local dev and prod can see the same
    // shape; `isProduction: false` outside Vercel/production means the warnings/errors below are
    // informational only.
    readiness: getProductionReadiness(),
  });
}

export async function handleMarketLiveRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('market-live', clientKey, sendJson)) {
    return;
  }

  const language = queryValue(query, 'language', 'lang') === 'en' ? 'en' : 'ko';

  try {
    const ticker = cleanQueryText(queryValue(query, 'ticker'), 40);
    const name = cleanQueryText(queryValue(query, 'name'), 120);

    if (!ticker && !name) {
      sendJson(400, { error: 'Provide ticker or name.' });
      return;
    }

    const payload = await getLiveMarketDataWithCache({ ticker, name });
    const cacheHeaders = payload?.stale
      ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'public, max-age=15, s-maxage=15, stale-while-revalidate=30' };
    sendJson(200, payload, cacheHeaders);
  } catch (error) {
    if (error?.name === 'AbortError') {
      recordApiError('market-live', 'market-live-timeout', error);
      sendJson(504, { error: 'Quote lookup timed out. Check the ticker.', code: 'market-live-timeout' });
      return;
    }
    // Provider error codes stay in the log; the response says what the caller can act on.
    if (error?.message === 'symbol-not-found') {
      sendJson(404, {
        error: 'symbol-not-found',
        message:
          language === 'en'
            ? 'Symbol not found. Please check the ticker.'
            : '해당 종목을 찾지 못했습니다. 티커를 확인해 주세요.',
      });
      return;
    }
    recordApiError('provider', 'market-live-failed', error);
    sendJson(502, {
      error: 'quote-unavailable',
      message:
        language === 'en'
          ? 'Live quote is temporarily unavailable. Please try again shortly.'
          : '지금은 시세를 가져올 수 없습니다. 잠시 후 다시 시도해 주세요.',
    });
  }
}

export async function handleMarketSearchRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('market-search', clientKey, sendJson)) {
    return;
  }

  try {
    const searchQuery = cleanQueryText(queryValue(query, 'query', 'q'), 120);
    const limit = Math.min(12, Math.max(1, Number(queryValue(query, 'limit') || 10) || 10));

    // Allow 1-character queries for Hangul or single-letter US tickers (e.g. V, F, T, O, C).
    if (searchQuery.length < 1) {
      sendJson(200, { suggestions: [] });
      return;
    }

    const suggestions = await searchMarketSymbolSuggestions(searchQuery, { limit });
    sendJson(
      200,
      { suggestions },
      { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' },
    );
  } catch (error) {
    sendProviderError(sendJson, error, 'Market search failed.', 'market-search-failed');
  }
}

function sendSecError(sendJson, error, code) {
  if (error instanceof DartNotConfiguredError) {
    sendJson(503, { error: error.message, code: error.code });
    return;
  }
  if (error instanceof SecNotConfiguredError) {
    sendJson(503, { error: error.message, code: error.code });
    return;
  }
  sendProviderError(sendJson, error, 'SEC EDGAR lookup failed.', code);
}

// 유명인 tab: find any SEC filer (fund, company or person) by name.
export async function handleGuruSearchRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }
  if (!enforceRateLimit('gurus-search', clientKey, sendJson)) {
    return;
  }
  const text = cleanQueryText(queryValue(query, 'q'), 80);
  if (text.length < 2) {
    sendJson(400, { error: 'Type at least 2 characters.' });
    return;
  }
  // Korean listed companies answer locally (no network); SEC results are added when configured.
  const korean = searchKoreanCompanies(text).map((company) => ({ ...company, source: 'dart' }));
  const cacheHeaders = { 'Cache-Control': 'public, max-age=120, s-maxage=600, stale-while-revalidate=1200' };
  try {
    const sec = !/[^ -~]/.test(text) ? await searchSecEntities(text) : matchCuratedSecEntities(text);
    sendJson(200, { results: [...korean, ...sec] }, cacheHeaders);
  } catch (error) {
    const curated = matchCuratedSecEntities(text);
    if (korean.length || curated.length) {
      sendJson(200, { results: [...korean, ...curated] }, cacheHeaders);
      return;
    }
    sendSecError(sendJson, error, 'gurus-search-failed');
  }
}

// 유명인 tab: a filer's latest 13F portfolio (with quarter-over-quarter changes) and/or recent
// Form 4 trades, read from EDGAR behind a short cache.
export async function handleGuruProfileRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }
  if (!enforceRateLimit('gurus-profile', clientKey, sendJson)) {
    return;
  }
  const cik = normalizeCik(queryValue(query, 'cik'));
  const etf = cleanQueryText(queryValue(query, 'etf'), 12).replace(/[^A-Za-z.]/g, '');
  const buzz = cleanQueryText(queryValue(query, 'buzz'), 40).replace(/[^a-z0-9-]/gi, '');
  const dart = cleanQueryText(queryValue(query, 'dart'), 10).replace(/\D/g, '');
  if (!cik && !etf && !buzz && !dart) {
    sendJson(400, { error: 'Provide cik, etf, buzz or dart.' });
    return;
  }
  try {
    if (dart) {
      const profile = await fetchKoreanProfile(dart);
      if (!profile) {
        sendJson(404, { error: 'Unknown DART corp code.' });
        return;
      }
      sendJson(200, profile, { 'Cache-Control': 'public, max-age=300' });
      return;
    }
    const profile = buzz ? await fetchBuzzProfile(buzz) : etf ? await fetchEtfProfile(etf) : await fetchSecProfile(cik);
    sendJson(200, profile, { 'Cache-Control': 'public, max-age=300' });
  } catch (error) {
    sendSecError(sendJson, error, 'gurus-profile-failed');
  }
}

// 유명인 tab: live price, today's move and the move since the filing's period end for the
// holdings on screen (13F itself can't be real time, prices can).
export async function handleGuruQuotesRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }
  if (!enforceRateLimit('gurus-quotes', clientKey, sendJson)) {
    return;
  }
  const tickers = cleanQueryText(queryValue(query, 'symbols'), 600)
    .split(',')
    .map((symbol) => symbol.trim())
    .filter(Boolean);
  if (!tickers.length) {
    sendJson(400, { error: 'Provide symbols.' });
    return;
  }
  try {
    const payload = await fetchGuruQuotes(tickers, { since: normalizeSince(queryValue(query, 'since')) });
    sendJson(200, payload, { 'Cache-Control': 'public, max-age=30' });
  } catch (error) {
    sendProviderError(sendJson, error, 'Quote lookup failed.', 'gurus-quotes-failed');
  }
}

// SEC and Yahoo have nothing for Korean listings; their statements come from DART.
async function fetchFinancialsWithDart({ ticker, name, language = 'ko' }) {
  const fromDart = async (symbol) => {
    try {
      return await fetchKoreanFinancials(symbol, { language });
    } catch (error) {
      if (!(error instanceof DartNotConfiguredError)) {
        recordApiError('provider', 'dart-financials-failed', error);
      }
      return null;
    }
  };

  const direct = ticker ? await fromDart(ticker) : null;
  if (direct) {
    return direct;
  }

  const payload = await fetchCompanyFinancialsFromProviders({ ticker, name, language });
  return payload.status === 'empty' && !ticker ? ((await fromDart(payload.symbol)) ?? payload) : payload;
}

export async function handleMarketFinancialsRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('market-financials', clientKey, sendJson)) {
    return;
  }

  try {
    const ticker = cleanQueryText(queryValue(query, 'ticker'), 40);
    const name = cleanQueryText(queryValue(query, 'name'), 120);
    const language = queryValue(query, 'language', 'lang') === 'en' ? 'en' : 'ko';

    if (!ticker && !name) {
      sendJson(400, { error: 'Provide ticker or name.' });
      return;
    }

    const payload = await fetchFinancialsWithDart({ ticker, name, language });
    const cacheHeaders =
      payload?.status === 'ok'
        ? { 'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800' }
        : undefined;
    sendJson(200, payload, cacheHeaders);
  } catch (error) {
    sendProviderError(sendJson, error, 'Company financials fetch failed.', 'market-financials-failed');
  }
}

// A ticker made only of digits is AtomFolio's convention for a Korean-listed code (e.g. KODEX/
// TIGER products like "360750"); anything else (AAPL, NVDA, 005930.KS-style suffixed forms would
// still start with digits so they're still treated as domestic) is treated as foreign.
function isDomesticTicker(ticker) {
  return /^\d/.test(ticker);
}

function sortByPublishedAtDesc(items) {
  return [...items].sort((left, right) => {
    const leftTime = Number(left.publishedAt);
    const rightTime = Number(right.publishedAt);
    const leftHasTime = Number.isFinite(leftTime);
    const rightHasTime = Number.isFinite(rightTime);

    if (leftHasTime && rightHasTime) {
      return rightTime - leftTime;
    }

    return leftHasTime ? -1 : rightHasTime ? 1 : 0;
  });
}

// Finnhub becomes the primary source once it's configured and either the request is in English
// or at least one held ticker is foreign — Bing RSS drops down to being Finnhub's own failure
// fallback instead of standing in for "foreign news" by default the way it used to.
async function fetchMarketNewsWithFinnhubPromotion({ query, tickers, language, mode, refreshKey, signal }) {
  const foreignTickers = tickers.filter((ticker) => !isDomesticTicker(ticker));
  const domesticTickers = tickers.filter(isDomesticTicker);
  const shouldPreferFinnhub = isFinnhubConfigured() && (language === 'en' || foreignTickers.length > 0);

  if (!shouldPreferFinnhub) {
    return fetchMarketNewsFromProviders({ query, tickers, language, mode, refreshKey, signal });
  }

  try {
    const finnhubItems = foreignTickers.length
      ? await fetchFinnhubCompanyNewsForSymbols(foreignTickers, { signal })
      : await fetchFinnhubGeneralNews({ signal });

    if (!finnhubItems.length) {
      throw new Error('finnhub-empty-result');
    }

    let combinedItems = sortByPublishedAtDesc(finnhubItems);
    let source = 'Finnhub';

    if (domesticTickers.length) {
      try {
        const domesticPayload = await fetchMarketNewsFromProviders({
          query,
          tickers: domesticTickers,
          language: 'ko',
          mode,
          refreshKey,
          signal,
        });
        combinedItems = sortByPublishedAtDesc([...combinedItems, ...(domesticPayload?.items ?? [])]);
        source = domesticPayload?.items?.length
          ? language === 'en'
            ? 'Finnhub + Naver'
            : 'Finnhub + 네이버'
          : source;
      } catch {
        // The domestic half failing shouldn't throw away the foreign half already in hand.
      }
    }

    return {
      query: query || (language === 'en' ? 'stock market news' : '주식 뉴스'),
      items: uniqueNewsItems(combinedItems, 12),
      source,
      mode,
      fetchedAt: Date.now(),
    };
  } catch {
    // Finnhub unreachable/unconfigured/empty — fall back to the pre-existing pipeline exactly as
    // before (which still ends in Bing RSS for foreign-language queries).
    return fetchMarketNewsFromProviders({ query, tickers, language, mode, refreshKey, signal });
  }
}

const NEWS_DEFAULT_PAGE_SIZE = 20;
const NEWS_MAX_PAGE_SIZE = 40;

function parsePositiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

export async function handleMarketNewsRequest({ method, query, clientKey, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('market-news', clientKey, sendJson)) {
    return;
  }

  try {
    const newsQuery = cleanQueryText(queryValue(query, 'query'), 80);
    const tickers = String(queryValue(query, 'tickers') ?? '')
      .split(',')
      .map((ticker) => ticker.trim().slice(0, 18))
      .filter(Boolean)
      .slice(0, 5);
    const language = queryValue(query, 'language') === 'en' ? 'en' : 'ko';
    const mode = queryValue(query, 'mode') === 'search' ? 'search' : 'today';
    const refreshKey = cleanQueryText(queryValue(query, '_ts', 'refresh'), 32);
    const page = parsePositiveInt(queryValue(query, 'page'), 1, { min: 1 });
    const pageSize = parsePositiveInt(queryValue(query, 'pageSize'), NEWS_DEFAULT_PAGE_SIZE, {
      min: 1,
      max: NEWS_MAX_PAGE_SIZE,
    });

    // The cache holds one big pool per (language, mode, query, tickers) — see newsCache.mjs's key,
    // which deliberately excludes page/pageSize — so paging through it past page 1 costs nothing
    // beyond an array slice until the whole pool ages out of the 2.5 min cache.
    const isDefaultFeed = mode === 'today' && !newsQuery && !tickers.length;
    let payload;
    try {
      payload = await getMarketNewsWithCache(
        { query: newsQuery, tickers, language, mode, refreshKey },
        { fetcher: fetchMarketNewsWithFinnhubPromotion },
      );
    } catch (fetchError) {
      // Every live provider failed (cold instance, scrape blocked). The default feed can still
      // show archived articles instead of an empty panel with an error.
      const archived = isDefaultFeed ? await readArchivedNews({ language }) : [];
      if (!archived.length) {
        throw fetchError;
      }
      payload = {
        query: language === 'en' ? 'stock market news' : '주식 뉴스',
        items: archived,
        source: language === 'en' ? 'Saved news' : '저장된 뉴스',
        mode: 'today',
        fetchedAt: Date.now(),
        stale: true,
        archiveOnly: true,
        cache: { hit: true },
      };
    }
    const liveItems = Array.isArray(payload?.items) ? payload.items : [];
    let allItems = liveItems;

    // Archive fresh fetches in the background so DB/file I/O never delays the response.
    if (!payload?.cache?.hit) {
      void archiveNewsItems(liveItems, { language }).catch(() => {});
    }
    if (isDefaultFeed && !payload.archiveOnly) {
      allItems = mergeLiveAndArchivedNews(liveItems, await readArchivedNews({ language }));
    }

    const start = (page - 1) * pageSize;
    let pageItems = allItems.slice(start, start + pageSize);
    // Tight deadline for archived thumbnail backfill so responses stay fast.
    if (pageItems.some((item) => !item.thumbnailUrl)) {
      const filled = await enrichWithOgImages(pageItems, { deadlineMs: 450 });
      const newlyFilled = filled.filter((item, index) => item.thumbnailUrl && !pageItems[index].thumbnailUrl);
      if (newlyFilled.length) {
        void archiveNewsItems(newlyFilled, { language }).catch(() => {});
      }
      pageItems = filled;
    }

    // Public headlines, so the CDN may answer the next visitor at once and refresh behind it.
    const cacheHeaders =
      refreshKey || payload.stale
        ? undefined
        : { 'Cache-Control': 'public, s-maxage=45, stale-while-revalidate=600' };

    sendJson(
      200,
      {
        ...payload,
        items: pageItems,
        page,
        pageSize,
        totalCount: allItems.length,
        hasMore: start + pageItems.length < allItems.length,
      },
      cacheHeaders,
    );
  } catch (error) {
    sendProviderError(sendJson, error, 'Market news fetch failed.', 'market-news-failed');
  }
}

export async function handleSecurityEnrichRequest({ method, readBody, clientKey, sendJson }) {
  if (method !== 'POST') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('security-enrich', clientKey, sendJson)) {
    return;
  }

  try {
    const body = await readBody();
    if (!isPlainObject(body)) {
      sendJson(400, { error: 'Request body must be a JSON object.' });
      return;
    }

    const force = Boolean(body.force);

    if (Array.isArray(body.items)) {
      const validationError = validateArrayLimit(body.items, 'items', MAX_SECURITY_ENRICH_ITEMS);
      if (validationError) {
        sendJson(400, { error: validationError });
        return;
      }

      sendJson(200, await enrichSecurityItems(body.items, { force }));
      return;
    }

    if (Array.isArray(body.identifiers)) {
      const validationError = validateArrayLimit(body.identifiers, 'identifiers', MAX_IDENTIFIER_COUNT);
      if (validationError) {
        sendJson(400, { error: validationError });
        return;
      }

      sendJson(200, await enrichSecurityIdentifiers(body.identifiers, { force }));
      return;
    }

    sendJson(400, {
      error: 'Provide an items array or identifiers array.',
    });
  } catch (error) {
    recordApiError('security-enrichment', 'security-enrichment-failed', error);
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Security enrichment failed.'),
    });
  }
}

export async function handlePortfolioIngestRequest({ method, readBody, clientKey, sendJson }) {
  if (method !== 'POST') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!enforceRateLimit('portfolio-ingest', clientKey, sendJson)) {
    return;
  }

  try {
    const body = await readBody();
    if (!isPlainObject(body)) {
      sendJson(400, { error: 'Request body must be a JSON object.' });
      return;
    }

    const fileName = cleanQueryText(body.fileName, MAX_FILE_NAME_LENGTH) || 'portfolio.csv';
    const text = String(body.text ?? '');

    if (!text.trim()) {
      sendJson(400, { error: 'Upload text is empty.' });
      return;
    }

    sendJson(200, await ingestPortfolioText(fileName, text));
  } catch (error) {
    recordApiError('portfolio-ingest', 'portfolio-ingest-failed', error);
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Portfolio ingestion failed.'),
    });
  }
}

// Cheap poll target for the desktop widget's fast version-check loop (see desktop/src/main.js's
// startVersionPolling) — a client polls this far more often than it would ever want to run the
// real handlePortfolioCollectionRequest below, just to learn whether anything's actually worth
// fetching. GET-only; nothing here needs a body or a write path.
export async function handleWorkspaceVersionRequest({ method, workspaceId, sendJson }) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  try {
    sendJson(200, { version: await getWorkspaceVersion(workspaceId) });
  } catch (error) {
    recordApiError('portfolio-version', 'portfolio-version-failed', error, { workspaceId });
    sendJson(500, {
      error: errorMessage(error, 'Portfolio version check failed.'),
    });
  }
}

export async function handlePortfolioCollectionRequest({
  method,
  workspaceId,
  readBody,
  sendJson,
}) {
  try {
    if (method === 'GET') {
      sendJson(200, await listPortfolios(workspaceId));
      return;
    }

    if (method === 'POST') {
      const body = await readBody();
      const validationError = validatePortfolioPayload(body);
      if (validationError) {
        sendJson(400, { error: validationError });
        return;
      }

      sendJson(201, await createPortfolio(workspaceId, body));
      return;
    }

    sendMethodNotAllowed(sendJson);
  } catch (error) {
    recordApiError('portfolio', 'portfolio-collection-failed', error, { method, workspaceId });
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Portfolio API failed.'),
    });
  }
}

export async function handlePortfolioImportsRequest({
  method,
  workspaceId,
  readBody,
  sendJson,
}) {
  try {
    if (method === 'GET') {
      sendJson(200, await listImportHistory(workspaceId));
      return;
    }

    if (method === 'POST') {
      const body = await readBody();
      const validationError = validateImportPayload(body);
      if (validationError) {
        sendJson(400, { error: validationError });
        return;
      }

      sendJson(201, await saveImportHistory(workspaceId, body));
      return;
    }

    sendMethodNotAllowed(sendJson);
  } catch (error) {
    recordApiError('portfolio-imports', 'portfolio-imports-failed', error, { method, workspaceId });
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Import history API failed.'),
    });
  }
}

export async function handlePortfolioItemRequest({
  method,
  workspaceId,
  portfolioId,
  readBody,
  sendJson,
}) {
  if (!portfolioId) {
    sendJson(400, { error: 'Portfolio id is required.' });
    return;
  }

  try {
    if (method === 'GET') {
      const portfolio = await getPortfolio(workspaceId, portfolioId);
      if (!portfolio) {
        sendJson(404, { error: 'Portfolio not found.' });
        return;
      }

      sendJson(200, { workspaceId, portfolio });
      return;
    }

    if (method === 'PUT' || method === 'PATCH') {
      const body = await readBody();
      const validationError = validatePortfolioPayload(body);
      if (validationError) {
        sendJson(400, { error: validationError });
        return;
      }

      const payload = await updatePortfolio(workspaceId, portfolioId, body);
      if (!payload) {
        sendJson(404, { error: 'Portfolio not found.' });
        return;
      }

      sendJson(200, payload);
      return;
    }

    if (method === 'DELETE') {
      const deleted = await deletePortfolio(workspaceId, portfolioId);
      if (!deleted) {
        sendJson(404, { error: 'Portfolio not found.' });
        return;
      }

      sendJson(200, { workspaceId, deleted: true, id: portfolioId });
      return;
    }

    sendMethodNotAllowed(sendJson);
  } catch (error) {
    recordApiError('portfolio', 'portfolio-item-failed', error, {
      method,
      workspaceId,
      portfolioId,
    });
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Portfolio API failed.'),
    });
  }
}

export async function handleWorkspaceSessionRequest({
  method,
  workspaceSession,
  sendJson,
}) {
  if (method !== 'GET') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  sendJson(200, {
    authenticated: Boolean(workspaceSession?.authenticated),
    trusted: Boolean(workspaceSession?.trusted),
    workspaceId: String(workspaceSession?.workspaceId ?? ''),
    user: workspaceSession?.user ?? null,
  });
}

export async function handleWorkspaceClaimGuestRequest({
  method,
  authContext,
  readBody,
  sendJson,
}) {
  if (method !== 'POST') {
    sendMethodNotAllowed(sendJson);
    return;
  }

  if (!authContext?.user) {
    sendJson(401, {
      error: 'Authentication is required to claim a guest workspace.',
      code: 'workspace-auth-required',
    });
    return;
  }

  try {
    const body = await readBody();
    if (!isPlainObject(body)) {
      sendJson(400, { error: 'Request body must be a JSON object.' });
      return;
    }

    const guestWorkspaceId = cleanQueryText(body.guestWorkspaceId, 80);
    const targetWorkspaceId =
      cleanQueryText(body.targetWorkspaceId, 80) || `user:${authContext.user.id}`;

    const payload = await claimGuestWorkspaceForUser({
      guestWorkspaceId,
      targetWorkspaceId,
      user: authContext.user,
      removeGuest: Boolean(body.removeGuest),
    });

    sendJson(payload.ok ? 200 : payload.statusCode || 400, payload);
  } catch (error) {
    recordApiError('workspace', 'workspace-claim-failed', error);
    sendJson(requestErrorStatus(error), {
      error: errorMessage(error, 'Workspace claim failed.'),
    });
  }
}

export async function handleWorkspaceDeviceTokenRequest({
  method,
  authContext,
  sendJson,
}) {
  if (!authContext?.user) {
    sendJson(401, {
      error: 'Authentication is required.',
      code: 'workspace-auth-required',
    });
    return;
  }

  if (method === 'POST') {
    // Requiring a real Clerk session (not an existing device token) to mint a new one is the
    // actual revocation boundary this feature has: if a device token leaks, the legitimate owner
    // signs into the web app with Clerk and generates a new one, which immediately invalidates
    // whatever leaked (issueDeviceTokenForUser revokes any prior token for that user first).
    if (authContext.user.authProvider !== 'clerk') {
      sendJson(403, {
        error: 'Sign in with your account in the browser (not a device connection code) to create a new one.',
        code: 'device-token-requires-clerk-session',
      });
      return;
    }

    try {
      const token = await issueDeviceTokenForUser(authContext.user.id);
      sendJson(201, { ok: true, token, workspaceId: `user:${authContext.user.id}` });
    } catch (error) {
      recordApiError('workspace', 'device-token-issue-failed', error);
      sendJson(500, {
        error: errorMessage(error, 'Could not create a desktop connection code.'),
      });
    }
    return;
  }

  if (method === 'DELETE') {
    // Revoking only ever affects the caller's own tokens (userId comes from the verified auth
    // context, never client input), so allowing either a Clerk session or an existing device
    // token to trigger this is safe — "I lost my laptop, kill all desktop connections" is a
    // reasonable thing to do from either.
    try {
      const revoked = await revokeDeviceTokensForUser(authContext.user.id);
      sendJson(200, { ok: true, revoked });
    } catch (error) {
      recordApiError('workspace', 'device-token-revoke-failed', error);
      sendJson(500, {
        error: errorMessage(error, 'Could not revoke desktop connection codes.'),
      });
    }
    return;
  }

  sendMethodNotAllowed(sendJson);
}
