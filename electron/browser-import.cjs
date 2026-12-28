'use strict';

const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { listProfiles } = require('./lib/browser-profiles.cjs');
const favicons = require('./favicon-cache.cjs');
const history = require('./history.cjs');

const KINDS = ['bookmarks', 'history', 'extensions'];

function read(profile, what, since) {
  return new Promise((resolve) => {
    const worker = new Worker(path.join(__dirname, 'lib', 'browser-reader.cjs'), {
      workerData: { browserImport: { profile, what, since } },
    });
    worker.once('message', (m) => {
      resolve(m);
      void worker.terminate();
    });
    worker.once('error', (err) =>
      resolve({ ok: false, code: '', error: String(err.message || err) }),
    );
  });
}

const list = () =>
  listProfiles().map(({ id, browser, profile, kind, many }) => ({
    id,
    browser,
    profile,
    many,
    extensions: kind === 'chromium',
  }));

/**
 * Reads one browser profile. History and icons are stored here; bookmarks and the list of
 * extensions go back to the window. Passwords and cookies are never read: browsers encrypt them.
 */
async function run(id, wanted) {
  const profile = listProfiles().find((p) => p.id === id);
  if (!profile) return { ok: false, code: 'gone' };
  const what = Object.fromEntries(KINDS.map((k) => [k, wanted?.[k] === true]));
  what.icons = what.bookmarks || what.history;
  const res = await read(profile, what, history.retentionCutoffMs());
  if (!res.ok) {
    console.warn('[import]', profile.browser, res.code, res.error);
    const busy = /^(EBUSY|EPERM|EACCES)$/.test(res.code) || /locked|busy/i.test(res.error);
    return { ok: false, code: busy ? 'busy' : 'failed' };
  }
  const { bookmarks, extensions } = res.data;
  return {
    ok: true,
    bookmarks: bookmarks || null,
    extensions: extensions || [],
    history: res.data.history ? history.importVisits(res.data.history) : 0,
    icons: res.data.icons ? favicons.importIcons(res.data.icons) : 0,
  };
}

module.exports = { list, run };
