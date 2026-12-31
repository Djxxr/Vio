// Suggestions under the address bar while something is being typed.

/** The session that asks: a private window uses its own, a Tor window never asks at all. */
function sessionFor({ mode, partition }, session) {
  if (mode === 'tor') return null;
  return mode === 'private' ? session.fromPartition(partition) : session.defaultSession;
}

async function searchSuggest(query, windowMeta, session) {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 80) return [];
  const ses = sessionFor(windowMeta, session);
  if (!ses) return [];
  try {
    const url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`;
    // What is being typed must not stay in the cache on the disk.
    const res = await ses.fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .slice(0, 6)
      .map((row) => (Array.isArray(row) ? String(row[0] || '') : String(row?.phrase || row || '')))
      .filter(Boolean);
  } catch {
    return [];
  }
}

module.exports = { searchSuggest };
