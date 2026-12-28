'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, net, shell } = require('electron');
const { t: tr } = require('../lib/locale.cjs');
const flatpak = require('./flatpak-update.cjs');

const DAY_MS = 24 * 60 * 60 * 1000;

// Flatpak is read-only and electron-updater would fall back to the AppImage updater and fail.
const IS_FLATPAK = Boolean(process.env.FLATPAK_ID);

let last = { status: 'idle' };
let updater = null;
let flatpakUpdate = null;
let flatpakFile = '';

const skipFile = () => path.join(app.getPath('userData'), 'update-skip.json');

function skippedVersion() {
  try {
    return String(JSON.parse(fs.readFileSync(skipFile(), 'utf8')).version || '');
  } catch {
    return '';
  }
}

function skipVersion(version) {
  if (!/^\d+\.\d+\.\d+/.test(String(version))) return { ok: false };
  fs.writeFileSync(skipFile(), JSON.stringify({ version: String(version) }));
  if (last.status === 'available') push({ ...last, skipped: true });
  return { ok: true };
}

function push(payload) {
  last = { flatpak: IS_FLATPAK, ...payload };
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('shell:update-status', last);
  }
}

const found = (version) =>
  push({ status: 'available', info: { version }, skipped: skippedVersion() === version });
const failed = (err) => push({ status: 'error', error: String(err?.message || err) });

function getUpdater() {
  if (updater) return updater;
  if (IS_FLATPAK) return null;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;

  if (!app.isPackaged) {
    const cfg = path.join(__dirname, '..', '..', 'dev-app-update.yml');
    if (!fs.existsSync(cfg)) return null;
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.updateConfigPath = cfg;
  }

  autoUpdater.on('checking-for-update', () => push({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => found(info.version));
  autoUpdater.on('update-not-available', () => push({ status: 'not-available' }));
  autoUpdater.on('error', failed);
  autoUpdater.on('download-progress', (p) =>
    push({ status: 'downloading', info: { percent: p.percent } }),
  );
  autoUpdater.on('update-downloaded', (info) =>
    push({ status: 'downloaded', info: { version: info.version } }),
  );

  updater = autoUpdater;
  return updater;
}

function getStatus() {
  return { ok: true, ...last };
}

async function checkForUpdates() {
  // An update being downloaded or waiting for a restart must not be forgotten by a new check.
  if (last.status === 'downloading' || last.status === 'downloaded') {
    push(last);
    return { ok: true, status: last.status };
  }
  if (IS_FLATPAK) {
    push({ status: 'checking' });
    try {
      flatpakUpdate = await flatpak.check(net.fetch, app.getVersion());
      if (flatpakUpdate) found(flatpakUpdate.version);
      else push({ status: 'not-available' });
      return { ok: true, status: last.status };
    } catch (err) {
      failed(err);
      return { ok: false, error: last.error, status: 'error' };
    }
  }
  const u = getUpdater();
  if (!u) {
    return {
      ok: false,
      error: app.isPackaged ? tr('main.upd.unavailable') : tr('main.upd.noDevConfig'),
      status: 'unavailable',
    };
  }
  try {
    await u.checkForUpdates();
    return { ok: true, status: last.status };
  } catch (err) {
    failed(err);
    return { ok: false, error: last.error, status: 'error' };
  }
}

async function downloadUpdate() {
  if (last.status !== 'available') return { ok: false, error: tr('main.upd.notFound') };
  const { version } = last.info;
  push({ status: 'downloading', info: { percent: 0 } });
  try {
    if (IS_FLATPAK) {
      let shown = 0;
      flatpakFile = await flatpak.download(
        net.fetch,
        flatpakUpdate,
        app.getPath('downloads'),
        (percent) => {
          if (percent - shown < 1) return;
          shown = percent;
          push({ status: 'downloading', info: { percent } });
        },
      );
      push({ status: 'downloaded', info: { version } });
    } else {
      await getUpdater().downloadUpdate();
    }
    return { ok: true };
  } catch (err) {
    failed(err);
    return { ok: false, error: last.error };
  }
}

async function installDownloaded() {
  if (last.status !== 'downloaded') return { ok: false, error: tr('main.upd.notDownloaded') };
  if (IS_FLATPAK) {
    const error = await shell.openPath(flatpakFile);
    if (!error) return { ok: true };
    shell.showItemInFolder(flatpakFile);
    return {
      ok: false,
      error: tr('main.upd.flatpakManual', {
        cmd: `flatpak install --user "${path.basename(flatpakFile)}"`,
      }),
    };
  }
  try {
    // The NSIS installer may kill this process before before-quit runs, so save the clean exit
    // now. Otherwise the new version would offer a crash restore.
    try {
      require('../data/session.cjs').markCleanExit();
    } catch (err) {
      console.warn('[updater] clean exit before install', err && err.message);
    }
    getUpdater().quitAndInstall(false, true);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

function scheduleStartupCheck() {
  if (!app.isPackaged) return;
  const quiet = () => void checkForUpdates().catch(() => {});
  setTimeout(quiet, 8_000);
  setInterval(quiet, DAY_MS).unref();
}

module.exports = {
  checkForUpdates,
  downloadUpdate,
  skipVersion,
  installDownloaded,
  getStatus,
  scheduleStartupCheck,
};
