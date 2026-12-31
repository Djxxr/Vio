'use strict';

// "Forget this site after closing": when its last tab is gone, the site loses its cookies, storage and saved
// files. What is open or waiting is written down, so a crash in between is finished at the next start.
const fs = require('node:fs');
const { siteOf, isPublicSuffix } = require('../lib/site.cjs');

const GRACE_MS = 8000;
const STILL_OPEN_MS = 15_000;
const DATA = [
  'cookies',
  'localStorage',
  'indexedDB',
  'fileSystems',
  'webSQL',
  'serviceWorkers',
  'backgroundFetch',
  'cache',
];

const belongs = (host, site) => host === site || host.endsWith(`.${site}`);

/** Removes everything a site keeps in a session, and nothing of any other site. */
async function clearSite(ses, site, known = []) {
  const hosts = new Set([site, `www.${site}`]);
  for (const origin of known) {
    const host = URL.canParse(origin) ? new URL(origin).hostname : '';
    if (belongs(host, site)) hosts.add(host);
  }
  for (const cookie of await ses.cookies.get({})) {
    const host = String(cookie.domain || '').replace(/^\./, '');
    if (!belongs(host, site)) continue;
    hosts.add(host);
    await ses.cookies
      .remove(`http${cookie.secure ? 's' : ''}://${host}${cookie.path || '/'}`, cookie.name)
      .catch(() => {});
  }
  const origins = [...hosts].flatMap((host) => [`https://${host}`, `http://${host}`]);
  await ses.clearData({ origins, dataTypes: DATA });
}

/**
 * @param {object} deps
 * @param {string} deps.file
 * @param {(file: string, text: string) => void} deps.write
 * @param {() => Electron.Session[]} deps.sessions
 * @param {(site: string) => boolean} deps.inUse  a page of the site is still running somewhere
 * @param {(site: string, from: unknown) => void} deps.tell  the site is about to be forgotten
 */
function createForgetSites({
  file,
  write,
  sessions,
  inUse,
  tell,
  clear = clearSite,
  graceMs = GRACE_MS,
}) {
  // window -> site -> addresses open there
  const open = new Map();
  const waiting = new Map();
  let written = '';

  const openSites = () => {
    const all = new Map();
    for (const sites of open.values())
      for (const [site, origins] of sites) all.set(site, [...(all.get(site) || []), ...origins]);
    return all;
  };

  function note() {
    const all = Object.fromEntries(openSites());
    for (const [site, { origins }] of waiting) all[site] = [...(all[site] || []), ...origins];
    for (const site of Object.keys(all)) all[site] = [...new Set(all[site])].slice(0, 50);
    const text = Object.keys(all).length ? JSON.stringify(all) : '';
    if (text === written) return;
    written = text;
    if (text) write(file, text);
    else fs.rmSync(file, { force: true });
  }

  async function forget(site) {
    const one = waiting.get(site);
    if (!one) return;
    if (inUse(site)) {
      one.timer = setTimeout(() => void forget(site), STILL_OPEN_MS);
      return;
    }
    for (const ses of sessions()) {
      await clear(ses, site, one.origins).catch((err) =>
        console.warn('[forget]', err && err.message),
      );
    }
    // Opened again in the meantime: it starts clean, and it will be forgotten again.
    if (waiting.get(site) === one) waiting.delete(site);
    note();
  }

  function changed(before, from) {
    const now = openSites();
    for (const site of now.keys()) {
      clearTimeout(waiting.get(site)?.timer);
      waiting.delete(site);
    }
    for (const [site, origins] of before) {
      if (now.has(site)) continue;
      const one = { origins, timer: null };
      one.timer = setTimeout(() => void forget(site), graceMs);
      waiting.set(site, one);
      tell(site, from);
    }
    note();
  }

  return {
    /** What a window has open of the sites that are to be forgotten: `[[site, [address…]]…]`. */
    report(from, sites) {
      const before = openSites();
      const mine = new Map();
      // Every page of a site seen while it was open counts, also one that has been left.
      for (const [site, origins] of sites)
        mine.set(
          site,
          [...new Set([...(open.get(from)?.get(site) || []), ...origins])].slice(0, 50),
        );
      open.set(from, mine);
      changed(before, from);
    },
    windowClosed(from) {
      if (!open.has(from)) return;
      const before = openSites();
      open.delete(from);
      changed(before, null);
    },
    /** The user pressed "Undo", or no longer wants the site forgotten. */
    keep(site) {
      clearTimeout(waiting.get(site)?.timer);
      waiting.delete(site);
      for (const sites of open.values()) sites.delete(site);
      note();
    },
    /** Finishes what the last run did not. Before the first page loads. */
    async finish() {
      let left;
      try {
        left = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        return;
      }
      for (const [site, origins] of Object.entries(left || {})) {
        if (siteOf(site) !== site || isPublicSuffix(site)) continue;
        for (const ses of sessions())
          await clear(ses, site, Array.isArray(origins) ? origins.map(String) : []).catch(() => {});
      }
      fs.rmSync(file, { force: true });
    },
  };
}

module.exports = { createForgetSites, clearSite };
