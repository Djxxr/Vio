'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BAR = 'folder-bar';
const OTHER = 'folder-other';
const MAX_VISITS = 20000;
const MAX_ICON_SITES = 1500;
const CHROME_EPOCH_MS = 11644473600000;

const chromeTime = (ms) => Math.round(Number(ms) - CHROME_EPOCH_MS);
const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

/** Opens a copy: the browser may be running, and its own files are never touched. */
function withDb(file, read) {
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-import-'));
  let db = null;
  try {
    const copy = path.join(dir, 'data.sqlite');
    fs.copyFileSync(file, copy);
    if (fs.existsSync(`${file}-wal`)) fs.copyFileSync(`${file}-wal`, `${copy}-wal`);
    db = new DatabaseSync(copy);
    return read((sql, ...args) => db.prepare(sql).all(...args));
  } finally {
    try {
      db?.close();
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Collects a tree in its own order; `at` of a folder = how many bookmarks stand before it. */
function collector() {
  const out = { folders: [], bookmarks: [] };
  let seq = 0;
  const walk = (children, folderId) => {
    let at = 0;
    for (const node of children) {
      if (node.children) {
        const id = `imp-${seq++}`;
        out.folders.push({ id, title: node.title, parentId: folderId, at });
        walk(node.children, id);
      } else if (/^(https?|ftp|file):/i.test(node.url || '')) {
        out.bookmarks.push({
          title: node.title,
          url: node.url,
          folderId,
          createdAt: node.createdAt || Date.now(),
        });
        at += 1;
      }
    }
  };
  return { out, walk };
}

function chromiumBookmarks(dir) {
  let roots;
  try {
    roots = JSON.parse(fs.readFileSync(path.join(dir, 'Bookmarks'), 'utf8')).roots || {};
  } catch (err) {
    if (err.code === 'ENOENT') return { folders: [], bookmarks: [] };
    throw err;
  }
  const node = (n) =>
    n.type === 'folder' || n.children
      ? { title: n.name || '', children: (n.children || []).map(node) }
      : {
          title: n.name || '',
          url: n.url,
          createdAt: n.date_added && chromeTime(n.date_added / 1000),
        };
  const { out, walk } = collector();
  walk((roots.bookmark_bar?.children || []).map(node), BAR);
  const synced = roots.synced?.children?.length ? [node({ ...roots.synced, type: 'folder' })] : [];
  // Vivaldi and Opera add roots of their own (such as "unsyncedPinboard").
  const extra = Object.entries(roots)
    .filter(
      ([k, v]) => !['bookmark_bar', 'other', 'synced', 'trash'].includes(k) && v?.children?.length,
    )
    .map(([, v]) => node({ ...v, type: 'folder' }));
  walk([...(roots.other?.children || []).map(node), ...synced, ...extra], OTHER);
  return out;
}

function firefoxBookmarks(dir) {
  const rows =
    withDb(path.join(dir, 'places.sqlite'), (all) =>
      all(`SELECT b.id, b.type, b.parent, b.title, b.guid, b.dateAdded, p.url
           FROM moz_bookmarks b LEFT JOIN moz_places p ON p.id = b.fk
           ORDER BY b.parent, b.position`),
    ) || [];
  const byParent = new Map();
  for (const r of rows) {
    if (!byParent.has(r.parent)) byParent.set(r.parent, []);
    byParent.get(r.parent).push(r);
  }
  const node = (r) =>
    r.type === 2
      ? { title: r.title || '', children: (byParent.get(r.id) || []).filter(kept).map(node) }
      : { title: r.title || '', url: r.url, createdAt: Math.round(Number(r.dateAdded) / 1000) };
  const kept = (r) => r.type === 2 || (r.type === 1 && r.url);
  const root = (guid) => {
    const r = rows.find((x) => x.guid === guid);
    return r ? node(r).children : [];
  };
  const { out, walk } = collector();
  walk(root('toolbar_____'), BAR);
  walk([...root('menu________'), ...root('unfiled_____'), ...root('mobile______')], OTHER);
  return out;
}

function chromiumHistory(dir, since) {
  return (
    withDb(path.join(dir, 'History'), (all) =>
      all(
        // In microseconds since 1601 the numbers do not fit into a JS number.
        `SELECT url, title, visit_count, typed_count, last_visit_time / 1000 AS at FROM urls
         WHERE hidden = 0 AND at > ? ORDER BY at DESC LIMIT ?`,
        since + CHROME_EPOCH_MS,
        MAX_VISITS,
      ),
    ) || []
  ).map((r) => ({
    url: r.url,
    title: r.title || '',
    lastVisit: chromeTime(r.at),
    visitCount: r.visit_count,
    typedCount: r.typed_count,
  }));
}

function firefoxHistory(dir, since) {
  return (
    withDb(path.join(dir, 'places.sqlite'), (all) =>
      all(
        `SELECT url, title, visit_count, typed, last_visit_date FROM moz_places
         WHERE hidden = 0 AND visit_count > 0 AND last_visit_date > ?
         ORDER BY last_visit_date DESC LIMIT ?`,
        since * 1000,
        MAX_VISITS,
      ),
    ) || []
  ).map((r) => ({
    url: r.url,
    title: r.title || '',
    lastVisit: Math.round(Number(r.last_visit_date) / 1000),
    visitCount: r.visit_count,
    typedCount: r.typed ? 1 : 0,
  }));
}

/** Prefers the icon closest to 32 px from above, so it stays sharp and small. */
const better = (a, b) => (a >= 32 ? (b >= 32 ? a < b : true) : a > b);

/**
 * Icons for the given pages. `host` marks the icon of the whole site; a page gets one of its own
 * only when it differs (Google Docs and Sheets share a host).
 */
function pickIcons(pages, urls) {
  const byPage = new Map();
  const byHost = new Map();
  for (const { page, icon, width } of pages) {
    const cur = byPage.get(page);
    if (!cur || better(width, cur.width)) byPage.set(page, { icon, width });
  }
  for (const [page, value] of byPage) {
    const host = hostOf(page);
    const cur = byHost.get(host);
    const depth = new URL(page).pathname.length;
    if (!cur || depth < cur.depth) byHost.set(host, { ...value, depth });
  }
  const out = new Map();
  for (const url of urls) {
    const host = hostOf(url);
    const site = byHost.get(host);
    if (!site) continue;
    out.set(`h ${host}`, { url, host: true, icon: site.icon });
    const own = byPage.get(url);
    if (own && own.icon !== site.icon) out.set(`p ${url}`, { url, host: false, icon: own.icon });
  }
  return [...out.values()];
}

const isWeb = (url) => /^https?:/i.test(url) && hostOf(url);

function chromiumIcons(dir, urls) {
  const file = [path.join(dir, 'Favicons'), path.join(dir, 'Network', 'Favicons')].find((f) =>
    fs.existsSync(f),
  );
  if (!file) return [];
  const hosts = new Set(urls.map(hostOf));
  return (
    withDb(file, (all) => {
      const pages = all(
        `SELECT m.page_url page, b.id icon, b.width width FROM icon_mapping m
         JOIN favicon_bitmaps b ON b.icon_id = m.icon_id WHERE length(b.image_data) > 0`,
      ).filter((r) => isWeb(r.page) && hosts.has(hostOf(r.page)));
      return pickIcons(pages, urls).map((i) => ({
        ...i,
        data: all('SELECT image_data d FROM favicon_bitmaps WHERE id = ?', i.icon)[0].d,
      }));
    }) || []
  );
}

function firefoxIcons(dir, urls) {
  const hosts = new Set(urls.map(hostOf));
  return (
    withDb(path.join(dir, 'favicons.sqlite'), (all) => {
      const pages = all(
        `SELECT p.page_url page, i.id icon, i.width width FROM moz_pages_w_icons p
         JOIN moz_icons_to_pages ip ON ip.page_id = p.id JOIN moz_icons i ON i.id = ip.icon_id
         UNION ALL SELECT icon_url page, id icon, width FROM moz_icons WHERE root = 1`,
      ).filter((r) => isWeb(r.page) && hosts.has(hostOf(r.page)));
      return pickIcons(pages, urls).map((i) => ({
        ...i,
        data: all('SELECT data d FROM moz_icons WHERE id = ?', i.icon)[0].d,
      }));
    }) || []
  );
}

/** Extensions from the Chrome Web Store: those Vio can install again by their id. */
function chromiumExtensions(dir) {
  const root = path.join(dir, 'Extensions');
  let ids = [];
  try {
    ids = fs.readdirSync(root).filter((id) => /^[a-p]{32}$/.test(id));
  } catch {}
  const out = [];
  for (const id of ids) {
    try {
      const version = fs.readdirSync(path.join(root, id)).sort().at(-1);
      const base = path.join(root, id, version);
      const m = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
      if (m.theme || m.app || !/clients2\.google(usercontent)?\.com/.test(m.update_url || ''))
        continue;
      // Parts of Chrome itself.
      if (['ghbmnnjooekpmoecnnnilnnbdlolhkhi', 'nmmhkkegccagdldgiimedpiccmgmieda'].includes(id))
        continue;
      const key = /^__MSG_(.+)__$/.exec(m.name)?.[1];
      let name = m.name;
      if (key) {
        const file = path.join(base, '_locales', m.default_locale || 'en', 'messages.json');
        const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
        const hit = Object.keys(messages).find((k) => k.toLowerCase() === key.toLowerCase());
        name = messages[hit]?.message || id;
      }
      out.push({ id, name });
    } catch {}
  }
  return out;
}

function read({ profile, what, since = 0 }) {
  const chromium = profile.kind === 'chromium';
  const result = {};
  if (what.extensions) result.extensions = chromium ? chromiumExtensions(profile.dir) : [];
  if (what.bookmarks) {
    result.bookmarks = (chromium ? chromiumBookmarks : firefoxBookmarks)(profile.dir);
  }
  if (what.history)
    result.history = (chromium ? chromiumHistory : firefoxHistory)(profile.dir, since);
  if (what.icons) {
    const urls = new Set((result.bookmarks?.bookmarks || []).map((b) => b.url));
    const seen = new Set();
    for (const v of [...(result.history || [])].sort((a, b) => b.visitCount - a.visitCount)) {
      if (seen.size >= MAX_ICON_SITES) break;
      if (seen.has(hostOf(v.url))) continue;
      seen.add(hostOf(v.url));
      urls.add(v.url);
    }
    // Missing icons are no reason to lose the rest.
    try {
      const web = [...urls].filter(isWeb);
      result.icons = (chromium ? chromiumIcons : firefoxIcons)(profile.dir, web);
    } catch {
      result.icons = [];
    }
  }
  return result;
}

const { parentPort, workerData } = require('node:worker_threads');
if (parentPort && workerData?.browserImport) {
  try {
    parentPort.postMessage({ ok: true, data: read(workerData.browserImport) });
  } catch (err) {
    parentPort.postMessage({ ok: false, code: err.code || '', error: String(err.message || err) });
  }
}

module.exports = { read };
