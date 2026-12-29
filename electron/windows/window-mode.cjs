const { session } = require('electron');
const security = require('../security/security.cjs');
const privacy = require('../privacy/privacy.cjs');
const downloads = require('../data/downloads.cjs');
const adblock = require('../adblock/adblock-plus.cjs');
const spellcheck = require('../system/spellcheck.cjs');
const {
  isPrivatePartition,
  createPrivatePartition,
  PRIVATE_PARTITION_RE,
} = require('../lib/partition-names.cjs');

const windowMeta = new WeakMap();

function setWindowMeta(bw, meta) {
  windowMeta.set(bw, {
    mode: meta.mode || 'normal',
    partition: meta.partition || null,
    restoreTabs: Array.isArray(meta.restoreTabs) ? meta.restoreTabs : null,
  });
}

function getWindowMeta(bw) {
  return windowMeta.get(bw) || { mode: 'normal', partition: null };
}

function privateSessionOf(meta) {
  return meta.mode === 'private' && isPrivatePartition(meta.partition)
    ? session.fromPartition(meta.partition)
    : null;
}

function getMetaForWebContents(wc) {
  const { BrowserWindow } = require('electron');
  const win = BrowserWindow.fromWebContents(wc);
  if (!win) return { mode: 'normal', partition: null };
  return getWindowMeta(win);
}

const wired = new WeakSet();
function ensurePrivateSession(ses) {
  if (!ses || wired.has(ses)) return;
  wired.add(ses);
  try {
    security.attachPermissionHandlers(ses);
    adblock.attachToSession(ses);
    downloads.attachToSession(ses, {
      tor: false,
      ephemeral: true,
      askMany: security.askManyDownloads,
      lastClick: require('../security/popups.cjs').lastGesture,
    });
    privacy.attachToSession(require('../lib/web-request-hub.cjs').sessionFacade(ses, 'privacy'), {
      isTracker: adblock.isTracker,
      askLocalNetwork: (wc, origin) => security.askLocalNetwork(ses, wc, origin),
      onBlocked: (d) => adblock.pushBlocked(String(d.webContentsId ?? 'global'), d.url),
    });
    spellcheck.applyToSession(ses, { tor: false });
  } catch (err) {
    console.warn('[window-mode] ensurePrivateSession', err);
  }
}

async function wipePrivatePartition(partition) {
  if (!isPrivatePartition(partition)) return;
  try {
    const ses = session.fromPartition(partition);
    downloads.forgetPrivateSession(ses);
    await ses.clearStorageData();
    await ses.clearCache();
  } catch (err) {
    console.warn('[window-mode] wipe', err);
  }
}

function purgeLegacyPrivatePartitionSync() {
  const { app } = require('electron');
  const fs = require('node:fs');
  const path = require('node:path');
  const userData = app.getPath('userData');
  const partDir = path.join(userData, 'Partitions', 'private');
  const flagPath = path.join(userData, 'purge-private-pending');
  const loggedPath = path.join(userData, 'purge-private-logged');

  const pending = fs.existsSync(flagPath);
  const exists = fs.existsSync(partDir);
  if (!exists && !pending) return { ok: true, skipped: true };

  try {
    if (exists) {
      fs.rmSync(partDir, { recursive: true, force: true });
    }
    if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath);
    if (fs.existsSync(loggedPath)) fs.unlinkSync(loggedPath);
    console.log('[window-mode] removed legacy Partitions/private');
    return { ok: true };
  } catch (err) {
    try {
      fs.writeFileSync(flagPath, String(Date.now()), { encoding: 'utf8' });
    } catch {}
    let alreadyLogged = false;
    try {
      alreadyLogged = fs.existsSync(loggedPath);
    } catch {}
    if (!alreadyLogged) {
      console.warn(
        '[window-mode] purge Partitions/private failed (will retry next start):',
        err && err.message ? err.message : err,
      );
      try {
        fs.writeFileSync(loggedPath, '1', { encoding: 'utf8' });
      } catch {}
    }
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

module.exports = {
  PRIVATE_PARTITION_RE,
  isPrivatePartition,
  createPrivatePartition,
  setWindowMeta,
  getWindowMeta,
  getMetaForWebContents,
  privateSessionOf,
  ensurePrivateSession,
  wipePrivatePartition,
  purgeLegacyPrivatePartitionSync,
};
