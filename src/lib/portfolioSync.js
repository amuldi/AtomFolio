// Pure helpers behind live-quote refresh and autosave, kept out of App.jsx so they can be tested.
// These sit on the two paths that write a user's holdings back to the server, which is where a
// silent bug costs real data (see applyQuotesToEntry).

// Writes live quotes onto the holdings of an entry. Only `items` (what is held now) changes —
// `timelineItems` is the recorded history and never receives a quote.
//
// Quotes are matched by security, not by position or object: an earlier version merged rows by
// index and dropped real holdings, and matching objects lost the quotes whenever anything else
// touched the holdings while the request was in flight. A holding whose lookup failed is simply
// absent from `quoteByKey` and keeps the price it already had.
export function applyQuotesToEntry(entry, quoteByKey, { keyOf, applyQuote }) {
  const items = Array.isArray(entry?.items) ? entry.items : [];
  let changed = false;
  const nextItems = items.map((item) => {
    const quote = quoteByKey.get(keyOf(item));
    if (!quote) {
      return item;
    }
    const next = applyQuote(item, quote);
    changed = changed || next !== item;
    return next;
  });

  return changed ? { ...entry, items: nextItems } : entry;
}

// The rows to refresh: the latest row of each holding. The first N rows of a long timeline are
// its oldest history, so seeding with them refreshed stale snapshots and skipped what's on screen.
export function selectLatestRowPerHolding(rows, identityKey, limit = Infinity) {
  const latest = new Map();
  (rows ?? []).forEach((row) => {
    const key = identityKey(row);
    // Re-insert so iteration order follows each holding's latest appearance.
    latest.delete(key);
    latest.set(key, row);
  });
  return [...latest.values()].slice(0, limit);
}

// Autosave: which entries differ from what the server last confirmed. `synced` maps
// `${workspaceId}|${entryId}` to the serialized JSON last known to match the server.
export function selectChangedEntries(entries, synced, workspaceId) {
  return (entries ?? [])
    .map((entry) => ({
      entry,
      key: `${workspaceId}|${entry.id}`,
      json: JSON.stringify(entry),
    }))
    .filter(({ key, json }) => synced.get(key) !== json);
}
