'use strict';

const { t: tr } = require('../lib/locale.cjs');

const fs = require('node:fs');
const path = require('node:path');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const crypto = require('node:crypto');
const os = require('node:os');

let app;
try {
  ({ app } = require('electron'));
} catch {
  app = null;
}

let rootOverride = null;

function historyDir() {
  if (rootOverride) return rootOverride;
  try {
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('userData'), 'history');
    }
  } catch {}
  return path.join(os.tmpdir(), 'djxxr-history');
}

function _setRootForTests(dir) {
  rootOverride = dir || null;
  loaded = false;
  visits.clear();
  queries = [];
  dirty = false;
  savedQueries = '';
}

let retention = '90';

const visits = new Map();
let queries = [];
let loaded = false;
let dirty = false;
let flushTimer = null;

const MAX_QUERIES = 80;
const DAY_MS = 24 * 60 * 60 * 1000;

function visitsPath() {
  return path.join(historyDir(), 'visits.jsonl');
}

function queriesPath() {
  return path.join(historyDir(), 'queries.json');
}

function faviconKeyFor(pageUrl) {
  let host = 'unknown';
  try {
    host = new URL(pageUrl).hostname.toLowerCase();
  } catch {}
  return crypto.createHash('sha1').update(host).digest('hex');
}

function uid() {
  return crypto.randomBytes(8).toString('hex');
}

function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    u.hash = '';
    // A name and password in the address are nobody's business later on.
    u.username = '';
    u.password = '';
    return u.href;
  } catch {
    return '';
  }
}

// URLs that must never enter history
function isExcludedUrl(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('about:') ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('chrome:') ||
    lower.startsWith('chrome-error:') ||
    lower.startsWith('chrome-extension:') ||
    lower.startsWith('devtools:') ||
    lower.startsWith('file:') ||
    lower.startsWith('javascript:')
  ) {
    return true;
  }
  if (/\.onion\b/i.test(s)) return true;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
    if (u.hostname === 'chromewebdata' || u.hostname === 'chrome-error') return true;
  } catch {
    return true;
  }
  return false;
}

function retentionCutoffMs() {
  if (retention === 'always' || retention === 'off') return 0;
  const days = Number(retention);
  if (!Number.isFinite(days) || days <= 0) return 0;
  return Date.now() - days * DAY_MS;
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  fs.mkdirSync(historyDir(), { recursive: true });
  try {
    const raw = fs.readFileSync(visitsPath(), 'utf8');
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try {
        const row = JSON.parse(t);
        if (!row || !row.url || isExcludedUrl(row.url)) continue;
        const url = normalizeUrl(row.url) || row.url;
        visits.set(url, {
          id: String(row.id || uid()),
          url,
          title: String(row.title || ''),
          faviconKey: String(row.faviconKey || faviconKeyFor(url)),
          lastVisit: Number(row.lastVisit) || Date.now(),
          visitCount: Math.max(1, Number(row.visitCount) || 1),
          typedCount: Math.max(0, Number(row.typedCount) || 0),
        });
      } catch {}
    }
  } catch {}
  try {
    const q = JSON.parse(fs.readFileSync(queriesPath(), 'utf8'));
    if (Array.isArray(q)) {
      queries = q
        .filter((x) => x && typeof x.q === 'string' && x.q.trim())
        .map((x) => ({ q: String(x.q).trim(), at: Number(x.at) || Date.now() }))
        .slice(0, MAX_QUERIES);
    }
  } catch {
    queries = [];
  }
  pruneExpired(false);
}

/** Visits can wait: a page changes its title many times, and the whole file is written each time. */
const VISIT_FLUSH_MS = 2000;
const FLUSH_MS = 50;
let flushAt = 0;

function scheduleFlush(ms = FLUSH_MS) {
  dirty = true;
  const at = Date.now() + ms;
  if (flushTimer && flushAt <= at) return;
  clearTimeout(flushTimer);
  flushAt = at;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      flushSync();
    } catch (err) {
      console.error('[history] flush', err);
    }
  }, ms);
}

let savedQueries = '';

function flushSync() {
  if (!dirty && loaded) return;
  ensureLoaded();
  fs.mkdirSync(historyDir(), { recursive: true });
  const lines = [];
  for (const v of visits.values()) {
    lines.push(JSON.stringify(v));
  }
  writeAtomicSync(visitsPath(), lines.length ? `${lines.join('\n')}\n` : '', 'utf8');
  const text = JSON.stringify(queries);
  if (text !== savedQueries) {
    writeAtomicSync(queriesPath(), text, 'utf8');
    savedQueries = text;
  }
  dirty = false;
}

function pruneExpired(persist = true) {
  if (retention === 'off') {
    if (visits.size) {
      visits.clear();
      if (persist) scheduleFlush();
    }
    return;
  }
  const cut = retentionCutoffMs();
  if (!cut) return;
  let changed = false;
  for (const [url, v] of visits) {
    if (v.lastVisit < cut) {
      visits.delete(url);
      changed = true;
    }
  }
  const before = queries.length;
  queries = queries.filter((q) => q.at >= cut);
  if (queries.length !== before) changed = true;
  if (changed && persist) scheduleFlush();
}

function frecencyScore(visitCount, typedCount, lastVisit, now = Date.now()) {
  const age = Math.max(0, now - (lastVisit || 0));
  let recency = 10;
  if (age < 4 * DAY_MS) recency = 100;
  else if (age < 14 * DAY_MS) recency = 70;
  else if (age < 31 * DAY_MS) recency = 50;
  else if (age < 90 * DAY_MS) recency = 30;
  else recency = 10;
  const typedBonus = 1 + Math.min(10, typedCount || 0) * 0.35;
  return (Math.max(1, visitCount || 1) * recency * typedBonus) | 0;
}

function setConfig(next) {
  ensureLoaded();
  if (next && typeof next === 'object') {
    if (next.retention != null) {
      const r = String(next.retention);
      if (r === '7' || r === '30' || r === '90' || r === 'always' || r === 'off') {
        retention = r;
      }
    }
  }
  pruneExpired(true);
  return { retention, count: visits.size, queries: queries.length };
}

function getConfig() {
  ensureLoaded();
  return { retention, count: visits.size, queries: queries.length };
}

function recordVisit(opts) {
  ensureLoaded();
  if (!opts || opts.tor) return { ok: false, reason: 'tor' };
  if (retention === 'off') return { ok: false, reason: 'off' };
  const url = normalizeUrl(opts.url);
  if (!url || isExcludedUrl(url)) return { ok: false, reason: 'excluded' };

  const now = Date.now();
  const existing = visits.get(url);
  if (opts.soft) {
    if (!existing) {
      visits.set(url, {
        id: uid(),
        url,
        title: String(opts.title || '')
          .trim()
          .slice(0, 500),
        faviconKey: faviconKeyFor(url),
        lastVisit: now,
        visitCount: 1,
        typedCount: 0,
      });
      scheduleFlush(VISIT_FLUSH_MS);
      return { ok: true, soft: true, created: true };
    }
    if (opts.title && String(opts.title).trim()) {
      const t = String(opts.title).trim();
      if (t !== '…' && t.length < 500 && t !== existing.title) {
        existing.title = t;
        scheduleFlush(VISIT_FLUSH_MS);
      }
    }
    return { ok: true, soft: true };
  }
  if (existing) {
    existing.lastVisit = now;
    existing.visitCount += 1;
    if (opts.typed) existing.typedCount += 1;
    if (opts.title && String(opts.title).trim()) {
      const t = String(opts.title).trim();
      if (t !== '…' && t.length < 500) existing.title = t;
    }
    visits.set(url, existing);
  } else {
    visits.set(url, {
      id: uid(),
      url,
      title: String(opts.title || '')
        .trim()
        .slice(0, 500),
      faviconKey: faviconKeyFor(url),
      lastVisit: now,
      visitCount: 1,
      typedCount: opts.typed ? 1 : 0,
    });
  }
  scheduleFlush(VISIT_FLUSH_MS);
  return { ok: true };
}

function recordQuery(q, opts) {
  ensureLoaded();
  if (opts?.tor) return { ok: false, reason: 'tor' };
  if (retention === 'off') return { ok: false, reason: 'off' };
  const t = String(q || '').trim();
  if (!t || t.length > 500) return { ok: false, reason: 'empty' };
  if (/^https?:/i.test(t) || t.startsWith('about:')) return { ok: false, reason: 'url' };
  queries = [{ q: t, at: Date.now() }, ...queries.filter((x) => x.q !== t)].slice(0, MAX_QUERIES);
  scheduleFlush();
  return { ok: true };
}

function importQueries(items) {
  ensureLoaded();
  if (!Array.isArray(items) || !items.length) return { ok: true, imported: 0 };
  let imported = 0;
  const existing = new Set(queries.map((x) => x.q.toLowerCase()));
  const incoming = [];
  for (const it of items) {
    const q = String(it?.q || '').trim();
    if (!q || q.length > 500) continue;
    if (/^https?:/i.test(q) || q.startsWith('about:')) continue;
    if (existing.has(q.toLowerCase())) continue;
    existing.add(q.toLowerCase());
    incoming.push({ q, at: typeof it.at === 'number' ? it.at : Date.now() });
    imported += 1;
  }
  if (incoming.length) {
    queries = [...incoming, ...queries].sort((a, b) => b.at - a.at).slice(0, MAX_QUERIES);
    scheduleFlush();
  }
  return { ok: true, imported };
}

/** Visits from another browser. Importing the same ones again changes nothing. */
function importVisits(rows) {
  ensureLoaded();
  if (retention === 'off') return 0;
  const cut = retentionCutoffMs();
  let added = 0;
  for (const r of rows) {
    const url = normalizeUrl(r.url);
    if (!url || isExcludedUrl(url) || !(r.lastVisit > cut) || r.lastVisit > Date.now()) continue;
    const old = visits.get(url);
    if (!old) added += 1;
    visits.set(url, {
      id: old?.id || uid(),
      url,
      title:
        old?.title ||
        String(r.title || '')
          .trim()
          .slice(0, 500),
      faviconKey: faviconKeyFor(url),
      lastVisit: Math.max(old?.lastVisit || 0, r.lastVisit),
      visitCount: Math.max(old?.visitCount || 0, Number(r.visitCount) || 1),
      typedCount: Math.max(old?.typedCount || 0, Number(r.typedCount) || 0),
    });
  }
  if (rows.length) scheduleFlush();
  return added;
}

function all() {
  ensureLoaded();
  return [...visits.values()];
}

/** Rows from a copy of Vio; they follow the rules of this history. */
function replaceAll(rows) {
  ensureLoaded();
  visits.clear();
  importVisits(rows);
  dirty = true;
  flushSync();
}

function matchText(hay, needle) {
  return String(hay || '')
    .toLowerCase()
    .includes(String(needle || '').toLowerCase());
}

/** What typing in the address bar is compared with. Kept per visit, or each key would read every address again. */
const searchable = new WeakMap();

function searchTextOf(v) {
  let hit = searchable.get(v);
  if (!hit || hit.title !== v.title) {
    const host = hostnameOf(v.url);
    hit = {
      title: v.title,
      host,
      shortHost: host.replace(/^www\./i, '').toLowerCase(),
      text: `${v.url}\n${v.title}`.toLowerCase(),
    };
    searchable.set(v, hit);
  }
  return hit;
}

function suggest(q, opts = {}) {
  ensureLoaded();
  if (opts.tor) return { completion: null, groups: [] };

  const limit = Math.min(8, Math.max(1, Number(opts.limit) || 8));
  const raw = String(q || '');
  const t = raw.trim().toLowerCase();
  const now = Date.now();

  const items = [];

  let completion = null;
  if (
    t &&
    !t.includes(' ') &&
    !t.startsWith('!') &&
    !/^https?:/i.test(t) &&
    opts.suggestHistory !== false
  ) {
    // Inline autocomplete: only host/URL prefix (never mid-string). Frecency + bookmarks + shortcuts.
    let best = null;
    const considerHost = (hostRaw, scoreBase) => {
      const host = String(hostRaw || '')
        .replace(/^www\./i, '')
        .toLowerCase();
      if (!host || host.length <= t.length) return;
      if (!host.startsWith(t.toLowerCase())) return;
      if (
        !best ||
        scoreBase > best.score ||
        (scoreBase === best.score && host.length < best.fill.length)
      )
        best = { fill: host, score: scoreBase };
    };
    for (const v of visits.values()) {
      const host = searchTextOf(v).shortHost;
      if (!host.startsWith(t)) continue;
      const score =
        frecencyScore(v.visitCount, v.typedCount, v.lastVisit, now) + 50 + v.typedCount * 20;
      considerHost(host, score);
    }
    if (Array.isArray(opts.bookmarks)) {
      for (const b of opts.bookmarks) {
        if (!b?.url) continue;
        try {
          considerHost(new URL(b.url).hostname, 600);
        } catch {}
      }
    }
    if (Array.isArray(opts.shortcuts)) {
      for (const s of opts.shortcuts) {
        if (!s?.url) continue;
        try {
          considerHost(new URL(s.url).hostname, 550);
        } catch {}
      }
    }
    for (const top of [
      'youtube.com',
      'google.com',
      'github.com',
      'wikipedia.org',
      'reddit.com',
      'facebook.com',
      'twitter.com',
      'x.com',
      'amazon.com',
      'netflix.com',
      'discord.com',
      'stackoverflow.com',
    ]) {
      considerHost(top, 200);
    }
    if (best) completion = { host: best.fill, fill: best.fill };
  }

  if (t.startsWith('!') && opts.suggestBangs !== false) {
    const key = t.slice(1);
    const bangs = Array.isArray(opts.bangs) ? opts.bangs : [];
    for (const b of bangs) {
      if (!b?.key) continue;
      if (
        b.key.startsWith(key) ||
        String(b.label || '')
          .toLowerCase()
          .includes(key)
      ) {
        items.push({
          kind: 'bang',
          title: `!${b.key}`,
          subtitle: b.label || '',
          fill: `!${b.key} `,
          score: 900 + (b.key === key ? 50 : 0),
        });
      }
    }
  } else if (t && opts.suggestHistory !== false) {
    // Only the best few are shown, so a long history is not turned into thousands of rows for each key.
    const best = [];
    for (const v of visits.values()) {
      const { host, text } = searchTextOf(v);
      if (!host || !text.includes(t)) continue;
      const score = frecencyScore(v.visitCount, v.typedCount, v.lastVisit, now);
      if (best.length === limit && score <= best[limit - 1].score) continue;
      let at = best.length;
      while (at > 0 && best[at - 1].score < score) at -= 1;
      best.splice(at, 0, { v, host, score });
      if (best.length > limit) best.pop();
    }
    for (const { v, host, score } of best) {
      items.push({
        kind: 'history',
        id: v.id,
        title: v.title || host,
        subtitle: v.url,
        url: v.url,
        faviconKey: v.faviconKey,
        score,
      });
    }
    for (const qi of queries) {
      if (!matchText(qi.q, t)) continue;
      items.push({
        kind: 'query',
        title: qi.q,
        subtitle: tr('main.query'),
        fill: qi.q,
        score: frecencyScore(2, 0, qi.at, now) + 5,
      });
    }
  } else if (!t && opts.suggestHistory !== false) {
    const recent = [...visits.values()].sort((a, b) => b.lastVisit - a.lastVisit).slice(0, 5);
    for (const v of recent) {
      items.push({
        kind: 'history',
        id: v.id,
        title: v.title || v.url,
        subtitle: v.url,
        url: v.url,
        faviconKey: v.faviconKey,
        score: frecencyScore(v.visitCount, v.typedCount, v.lastVisit, now),
      });
    }
  }

  if (t && Array.isArray(opts.bookmarks)) {
    for (const b of opts.bookmarks) {
      if (!b?.url) continue;
      if (!matchText(b.title, t) && !matchText(b.url, t)) continue;
      items.push({
        kind: 'bookmark',
        title: b.title || b.url,
        subtitle: b.url,
        url: b.url,
        score: 750,
      });
    }
  }

  if (t && Array.isArray(opts.openTabs)) {
    for (const tab of opts.openTabs) {
      if (!tab?.url || isExcludedUrl(tab.url)) continue;
      if (!matchText(tab.title, t) && !matchText(tab.url, t)) continue;
      items.push({
        kind: 'tab',
        tabId: tab.id,
        title: tab.title || tab.url,
        subtitle: tr('main.switchTab'),
        url: tab.url,
        score: 800,
      });
    }
  }

  if (t && Array.isArray(opts.shortcuts)) {
    for (const s of opts.shortcuts) {
      if (!s?.url) continue;
      if (!matchText(s.label, t) && !matchText(s.url, t)) continue;
      items.push({
        kind: 'shortcut',
        title: s.label || s.url,
        subtitle: tr('main.shortcut'),
        url: s.url,
        score: 700,
      });
    }
  }

  // Sort within kinds later; first global by score then take diversity
  items.sort((a, b) => (b.score || 0) - (a.score || 0));

  const kindOrder = ['history', 'bookmark', 'query', 'tab', 'shortcut', 'bang'];
  const kindLabel = {
    history: tr('main.suggest.history'),
    bookmark: tr('main.suggest.bookmarks'),
    query: tr('main.suggest.queries'),
    tab: tr('main.suggest.tabs'),
    shortcut: tr('main.suggest.shortcuts'),
    bang: 'Bangs',
  };

  const groups = [];
  const used = new Set();
  let remaining = limit;

  if (completion) remaining = Math.max(1, remaining - 0);

  for (const kind of kindOrder) {
    if (remaining <= 0) break;
    const slice = items.filter(
      (it) => it.kind === kind && !used.has(`${it.kind}:${it.url || it.title || it.fill}`),
    );
    if (!slice.length) continue;
    const take = slice.slice(0, remaining);
    for (const it of take) used.add(`${it.kind}:${it.url || it.title || it.fill}`);
    groups.push({ label: kindLabel[kind] || kind, items: take });
    remaining -= take.length;
  }

  return { completion, groups, tookMs: 0 };
}

function list(opts = {}) {
  ensureLoaded();
  pruneExpired(true);
  const q = String(opts.q || '')
    .trim()
    .toLowerCase();
  const limit = Math.min(5000, Math.max(1, Number(opts.limit) || 500));
  const offset = Math.max(0, Number(opts.offset) || 0);
  let rows = [...visits.values()];
  if (q) {
    rows = rows.filter((v) => searchTextOf(v).text.includes(q));
  }
  rows.sort((a, b) => b.lastVisit - a.lastVisit);
  const total = rows.length;
  return {
    total,
    items: rows.slice(offset, offset + limit),
    queries: queries.slice(0, MAX_QUERIES),
    retention,
  };
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function deleteById(id) {
  ensureLoaded();
  const want = String(id || '');
  for (const [url, v] of visits) {
    if (v.id === want) {
      visits.delete(url);
      scheduleFlush();
      return { ok: true };
    }
  }
  return { ok: false };
}

function deleteByUrl(url) {
  ensureLoaded();
  const n = normalizeUrl(url);
  if (n && visits.delete(n)) {
    scheduleFlush();
    return { ok: true };
  }
  return { ok: false };
}

function deleteDomain(host) {
  ensureLoaded();
  const h = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  if (!h) return { ok: false, removed: 0 };
  let removed = 0;
  for (const [url, v] of visits) {
    const vh = hostnameOf(v.url)
      .toLowerCase()
      .replace(/^www\./, '');
    if (vh === h || vh.endsWith(`.${h}`)) {
      visits.delete(url);
      removed += 1;
    }
  }
  if (removed) scheduleFlush();
  return { ok: true, removed };
}

function clear(opts = {}) {
  ensureLoaded();
  const range = opts.range ?? 'all';
  if (range === 'all') {
    visits.clear();
    queries = [];
    scheduleFlush();
    return { ok: true };
  }
  let cut = 0;
  if (range === 'hour') cut = Date.now() - 60 * 60 * 1000;
  else if (range === 'day') cut = Date.now() - DAY_MS;
  else if (range === 'week') cut = Date.now() - 7 * DAY_MS;
  else if (typeof range === 'number') cut = Date.now() - range;
  if (!cut) {
    visits.clear();
    queries = [];
  } else {
    for (const [url, v] of visits) {
      if (v.lastVisit >= cut) visits.delete(url);
    }
    queries = queries.filter((qi) => qi.at < cut);
  }
  scheduleFlush();
  return { ok: true };
}

function removeQuery(q) {
  ensureLoaded();
  const t = String(q || '').trim();
  const before = queries.length;
  queries = queries.filter((x) => x.q !== t);
  if (queries.length !== before) scheduleFlush();
  return { ok: true };
}

function init() {
  if (!app || typeof app.isReady !== 'function') {
    ensureLoaded();
    pruneExpired(true);
    return;
  }
  if (!app.isReady()) {
    app.whenReady().then(() => {
      ensureLoaded();
      pruneExpired(true);
    });
  } else {
    ensureLoaded();
    pruneExpired(true);
  }
}

module.exports = {
  init,
  setConfig,
  getConfig,
  recordVisit,
  recordQuery,
  importQueries,
  all,
  replaceAll,
  importVisits,
  retentionCutoffMs,
  suggest,
  list,
  deleteById,
  deleteByUrl,
  deleteDomain,
  clear,
  removeQuery,
  flushSync,
  faviconKeyFor,
  isExcludedUrl,
  frecencyScore,
  _setRootForTests,
};
