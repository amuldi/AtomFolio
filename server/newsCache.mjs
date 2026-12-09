// In-memory news cache with Stale-While-Revalidate + in-flight request coalescing.
// globalThis-backed so it survives `node --watch` reloads and stays warm on serverless instances.
const FRESH_TTL_MS = 45 * 1000;
const STALE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const state = globalThis.__ATOMFOLIO_NEWS_CACHE__ ?? new Map();
globalThis.__ATOMFOLIO_NEWS_CACHE__ = state;
const inFlight = globalThis.__ATOMFOLIO_NEWS_INFLIGHT__ ?? new Map();
globalThis.__ATOMFOLIO_NEWS_INFLIGHT__ = inFlight;

function cacheKey({ language, mode, query, tickers }) {
  const sortedTickers = [...(tickers ?? [])].map((ticker) => String(ticker).trim().toLowerCase()).sort();
  return [
    String(language ?? '').trim().toLowerCase(),
    String(mode ?? '').trim().toLowerCase(),
    String(query ?? '').trim().toLowerCase(),
    sortedTickers.join(','),
  ].join('|');
}

function evictOldestEntries() {
  while (state.size > MAX_CACHE_ENTRIES) {
    const oldestKey = state.keys().next().value;
    if (oldestKey == null) {
      return;
    }
    state.delete(oldestKey);
  }
}

function runFetchAndCache(key, params, fetcher) {
  const existing = inFlight.get(key);
  if (existing && !params.refreshKey) {
    return existing;
  }

  const promise = (async () => {
    const payload = await fetcher(params);
    const fetchedAt = Date.now();
    state.delete(key);
    state.set(key, { fetchedAt, payload });
    evictOldestEntries();
    return { ...payload, cache: { hit: false, cachedAt: fetchedAt } };
  })();

  inFlight.set(key, promise);
  promise.finally(() => {
    if (inFlight.get(key) === promise) {
      inFlight.delete(key);
    }
  });
  return promise;
}

export async function getMarketNewsWithCache(
  { query, tickers = [], language, mode, refreshKey },
  { fetcher, ttlMs = FRESH_TTL_MS, staleTtlMs = STALE_TTL_MS, now = Date.now() },
) {
  const key = cacheKey({ language, mode, query, tickers });
  const entry = state.get(key);
  const bypassRead = Boolean(refreshKey);
  const age = entry ? now - entry.fetchedAt : Infinity;

  if (!bypassRead && entry && age < ttlMs) {
    return { ...entry.payload, cache: { hit: true, cachedAt: entry.fetchedAt } };
  }

  // Stale-while-revalidate: serve immediately and refresh in the background so news opens
  // instantaneously while staying up to date in near real-time.
  if (!bypassRead && entry && age < staleTtlMs) {
    void runFetchAndCache(key, { query, tickers, language, mode, refreshKey: '' }, fetcher).catch(
      () => {},
    );
    return { ...entry.payload, cache: { hit: true, cachedAt: entry.fetchedAt, revalidating: true } };
  }

  try {
    return await runFetchAndCache(key, { query, tickers, language, mode, refreshKey }, fetcher);
  } catch (error) {
    if (entry) {
      return {
        ...entry.payload,
        stale: true,
        cache: {
          hit: true,
          cachedAt: entry.fetchedAt,
          staleReason: error instanceof Error ? error.message : 'news-fetch-failed',
        },
      };
    }
    throw error;
  }
}
