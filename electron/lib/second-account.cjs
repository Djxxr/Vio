'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, session } = require('electron');

// Sign-ins of the "second account" tabs. Cookies, storage and cache are its own; the protections, the
// passwords and the saved permissions are those of ordinary tabs, since it is the same person.
const PARTITION = 'persist:second';
let ses = null;
let cookies = Promise.resolve();

function open() {
  if (ses) return ses;
  ses = session.fromPartition(PARTITION);
  const security = require('../security/security.cjs');
  const adblock = require('../adblock/adblock-plus.cjs');
  require('../privacy/ua-chrome.cjs').applyToSession(ses);
  security.attachPermissionHandlers(ses);
  adblock.attachToSession(ses);
  require('../data/downloads.cjs').attachToSession(ses, {
    tor: false,
    second: true,
    askMany: security.askManyDownloads,
    lastClick: require('../security/popups.cjs').lastGesture,
  });
  require('../privacy/privacy.cjs').attachToSession(
    require('./web-request-hub.cjs').sessionFacade(ses, 'privacy'),
    {
      isTracker: adblock.isTracker,
      askLocalNetwork: (wc, origin) => security.askLocalNetwork(ses, wc, origin),
      onBlocked: (d) => adblock.pushBlocked(String(d.webContentsId ?? 'global'), d.url),
    },
  );
  require('../system/spellcheck.cjs').applyToSession(ses, { tor: false });
  require('../system/perf.cjs').syncFilms();
  cookies = require('../data/session-cookies.cjs').second.restore(ses);
  return ses;
}

/** Its session if it was ever used, else null. */
function existing() {
  if (ses) return ses;
  return fs.existsSync(path.join(app.getPath('userData'), 'Partitions', 'second')) ? open() : null;
}

/** Ordinary tabs and, if there is one, the second account. */
const ordinarySessions = () => [session.fromPartition('persist:main'), existing()].filter(Boolean);

/** Before the tabs of the last session load. */
function restored() {
  existing();
  return cookies;
}

async function clear() {
  const target = existing();
  if (!target) return { ok: true };
  await target.clearStorageData();
  await target.clearCache();
  await target.clearAuthCache();
  await target.cookies.flushStore();
  require('../data/session-cookies.cjs').second.save().catch(() => {});
  return { ok: true };
}

module.exports = {
  PARTITION,
  open,
  opened: () => ses,
  restored,
  ordinarySessions,
  isSecond: (candidate) => Boolean(ses) && candidate === ses,
  clear,
};
