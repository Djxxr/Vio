'use strict';

const { t: tr } = require('../lib/locale.cjs');

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, dialog, shell, BrowserWindow } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');

const RISKY_EXT = new Set([
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.scr',
  '.js',
  '.jse',
  '.vbs',
  '.vbe',
  '.wsf',
  '.wsh',
  '.lnk',
  '.iso',
  '.dmg',
  '.pkg',
  '.app',
  '.com',
  '.pif',
  '.cpl',
  '.msc',
  '.hta',
  '.reg',
  '.scf',
  '.url',
  '.jar',
  '.ws',
  '.wsc',
  '.chm',
  '.msix',
  '.msixbundle',
  '.appx',
  '.appxbundle',
  '.appinstaller',
  '.application',
  '.img',
  '.vhd',
  '.vhdx',
  '.xll',
  '.desktop',
  '.library-ms',
  '.search-ms',
  '.settingcontent-ms',
]);

/** A name as the system will really write it: "a.exe." ends up as a.exe, and "a.txt:b" as a hidden part. */
function safeName(name) {
  const clean = path
    .basename(String(name || '').replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/[. ]+$/, '')
    .trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)) return `_${clean}`;
  if (clean.length <= 200) return clean || 'download';
  const ext = path.extname(clean).slice(0, 20);
  return clean.slice(0, 200 - ext.length) + ext;
}

const records = new Map();
const liveItems = new Map();
// Private-window downloads -> their own session, so a retry never moves to persist:main.
const ephemeralSessions = new Map();
// Final paths of running downloads: their files do not exist yet, so the disk cannot tell.
const reservedPaths = new Set();
let pushHandler = null;

let config = {
  folder: '',
  askWhere: false,
};
let configLoaded = false;

function uid() {
  return crypto.randomBytes(8).toString('hex');
}

function storePath() {
  return path.join(app.getPath('userData'), 'downloads.json');
}

function configPath() {
  return path.join(app.getPath('userData'), 'downloads-config.json');
}

function ensureConfig() {
  if (configLoaded) return;
  configLoaded = true;
  if (!config.folder) {
    try {
      config.folder = app.getPath('downloads');
    } catch {
      config.folder = app.getPath('userData');
    }
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    if (raw && typeof raw === 'object') {
      if (typeof raw.folder === 'string' && raw.folder) config.folder = raw.folder;
      if (typeof raw.askWhere === 'boolean') config.askWhere = raw.askWhere;
    }
  } catch {}
}

function saveConfig() {
  ensureConfig();
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  writeAtomicSync(configPath(), JSON.stringify(config, null, 2));
}

function loadPersisted() {
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    if (!Array.isArray(raw)) return;
    for (const row of raw) {
      if (!row || row.tor) continue;
      const id = String(row.id || uid());
      records.set(id, {
        id,
        url: String(row.url || ''),
        filename: String(row.filename || 'download'),
        savePath: String(row.savePath || ''),
        receivedBytes: Number(row.receivedBytes) || 0,
        totalBytes: Number(row.totalBytes) || 0,
        state:
          row.state === 'completed' || row.state === 'cancelled' || row.state === 'interrupted'
            ? row.state
            : 'interrupted',
        startedAt: Number(row.startedAt) || Date.now(),
        endedAt: row.endedAt ? Number(row.endedAt) : undefined,
        speedBps: 0,
        canResume: Boolean(row.canResume),
        tor: false,
        mime: row.mime,
        risky: Boolean(row.risky),
      });
    }
  } catch {}
}

function persistList() {
  const list = [...records.values()]
    .filter((r) => !r.tor && !r.ephemeral)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .slice(0, 200);
  fs.mkdirSync(path.dirname(storePath()), { recursive: true });
  writeAtomicSync(storePath(), JSON.stringify(list, null, 2));
}

const updateListeners = new Set();
function emit() {
  if (pushHandler) pushHandler();
  for (const fn of updateListeners) fn();
}

// Downloads asked for by an extension, waiting for their will-download.
const asked = [];

/** Starts a download for an extension. Resolves with its id once it is on the list. */
/** "photos/cat.jpg" → ["photos"]: folders inside the one for downloads, and never outside of it. */
function foldersOf(filename) {
  const text = String(filename || '').replace(/\\/g, '/');
  const parts = text.split('/').slice(0, -1);
  if (/^(\/|[a-z]:)/i.test(text) || parts.some((p) => /^\.*$/.test(p.trim())) || parts.length > 10)
    throw new Error('Invalid filename');
  return parts.map(safeName);
}

function start(ses, url, { filename, askWhere } = {}) {
  return new Promise((resolve, reject) => {
    const entry = {
      ses,
      url,
      folders: foldersOf(filename),
      filename: filename ? safeName(filename) : '',
      askWhere,
      resolve,
      reject,
    };
    asked.push(entry);
    setTimeout(() => {
      const i = asked.indexOf(entry);
      if (i < 0) return;
      asked.splice(i, 1);
      reject(new Error('The download did not start'));
    }, 60_000).unref?.();
    ses.downloadURL(url);
  });
}

function enrichRecord(rec) {
  const row = { ...rec };
  if (!rec.tor && rec.state === 'completed' && rec.savePath) {
    row.fileMissing = !fs.existsSync(rec.savePath);
  }
  return row;
}

// A private window sees only its own downloads; every other window never sees private ones.
function visibleTo(rec, privateSession) {
  if (privateSession) return ephemeralSessions.get(rec.id) === privateSession;
  return !rec.ephemeral;
}

function list(privateSession = null) {
  return [...records.values()]
    .filter((rec) => visibleTo(rec, privateSession))
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .map(enrichRecord);
}

function getConfig() {
  ensureConfig();
  return { ...config };
}

function setConfig(next) {
  ensureConfig();
  if (next && typeof next === 'object') {
    if (typeof next.folder === 'string' && next.folder.trim()) config.folder = next.folder.trim();
    if (typeof next.askWhere === 'boolean') config.askWhere = next.askWhere;
  }
  saveConfig();
  return getConfig();
}

function uniquePath(dir, filename) {
  const base = path.basename(filename || 'download');
  const ext = path.extname(base);
  const stem = path.basename(base, ext) || 'download';
  let candidate = path.join(dir, base);
  let n = 1;
  while (
    reservedPaths.has(candidate) ||
    fs.existsSync(candidate) ||
    fs.existsSync(`${candidate}.part`)
  ) {
    candidate = path.join(dir, `${stem} (${n})${ext}`);
    n += 1;
    if (n > 9999) break;
  }
  return candidate;
}

function isRiskyName(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return RISKY_EXT.has(ext);
}

function writeZoneIdentifier(filePath) {
  if (process.platform !== 'win32') return;
  try {
    const zone = `${filePath}:Zone.Identifier`;
    fs.writeFileSync(zone, '[ZoneTransfer]\r\nZoneId=3\r\n', 'utf8');
  } catch (err) {
    console.warn('[downloads] Zone.Identifier', err.message || err);
  }
}

function torTempDir() {
  const dir = path.join(app.getPath('userData'), 'tor-downloads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function finalizePart(part, finalPath) {
  try {
    if (fs.existsSync(part)) {
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
      try {
        fs.renameSync(part, finalPath);
      } catch (err) {
        // "Ask where to save" may point to another drive, where rename does not work.
        if (err.code !== 'EXDEV') throw err;
        fs.copyFileSync(part, finalPath);
        fs.unlinkSync(part);
      }
    }
  } catch (err) {
    console.warn('[downloads] finalize part', err);
    return false;
  }
  writeZoneIdentifier(finalPath);
  return true;
}

function usableFolder() {
  try {
    fs.mkdirSync(config.folder, { recursive: true });
    return config.folder;
  } catch (err) {
    console.warn('[downloads] folder unavailable', err && err.message);
    const fallback = app.getPath('downloads');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function getMainWindow() {
  const wins = BrowserWindow.getAllWindows();
  return wins.find((w) => !w.isDestroyed()) || null;
}

const FILES_PER_CLICK = 10;
const CLICK_MS = 10_000;
const savedByPage = new WeakMap();
/** One file on its own is fine, and so are a few after a click. A page that goes on needs a yes. */
function mayStart(wc, lastClick, now = Date.now()) {
  const seen = savedByPage.get(wc) || { click: 0, count: 0, free: 1 };
  savedByPage.set(wc, seen);
  if (lastClick !== seen.click) Object.assign(seen, { click: lastClick, count: 0 });
  if (lastClick && now - lastClick < CLICK_MS && seen.count < FILES_PER_CLICK) {
    seen.count += 1;
    return true;
  }
  if (seen.free < 1) return false;
  seen.free -= 1;
  return true;
}

function attachToSession(ses, opts = {}) {
  const tor = Boolean(opts.tor);
  const ephemeral = Boolean(opts.ephemeral);
  if (ses.__djxxrDownloadsAttached) return;
  ses.__djxxrDownloadsAttached = true;
  ses.__djxxrDownloadsEphemeral = ephemeral;

  ses.on('will-download', (event, item, webContents) => {
    item.pause();
    ensureConfig();
    const chain = item.getURLChain?.() || [];
    const i = asked.findIndex(
      (a) => a.ses === ses && (a.url === item.getURL() || chain.includes(a.url)),
    );
    const wanted = i < 0 ? null : asked.splice(i, 1)[0];
    const filename = safeName(wanted?.filename || item.getFilename());
    // Electron takes the save path only during this event.
    const folder = path.join(usableFolder(), ...(wanted?.folders || []));
    if (wanted?.folders.length) fs.mkdirSync(folder, { recursive: true });
    const folderPath = uniquePath(folder, filename);
    const partPath = tor ? path.join(torTempDir(), `${uid()}.part`) : `${folderPath}.part`;
    reservedPaths.add(folderPath);
    item.once('done', () => reservedPaths.delete(folderPath));
    item.setSavePath(partPath);
    // A small file can be complete before the user answers the question below.
    let ended = '';
    item.once('done', (_e, state) => {
      ended = state;
    });
    const giveUp = () => {
      wanted?.reject(new Error('Download canceled by the user'));
      if (!ended) item.cancel();
      try {
        fs.rmSync(partPath, { force: true });
      } catch (err) {
        console.warn('[downloads] remove partial file', err && err.message);
      }
    };
    const url = item.getURL() || '';
    const totalBytes = item.getTotalBytes() || 0;
    const mime = item.getMimeType?.() || undefined;
    const page = webContents && !webContents.isDestroyed() ? webContents : null;
    // Opened by a link just for this file. Looked at now: the page may move on during the questions.
    const emptyTab = page && !page.mainFrame.url ? page : null;
    const run = async () => {
      const win = getMainWindow();

      if (page && !wanted && opts.askMany && !mayStart(page, opts.lastClick?.(page) || 0)) {
        let origin = '';
        try {
          origin = new URL(page.getURL()).origin;
        } catch {}
        if (!/^https?:/.test(origin) || !(await opts.askMany(ses, page, origin))) {
          giveUp();
          return;
        }
      }

      if (tor) {
        const ask = await dialog.showMessageBox(win || undefined, {
          type: 'warning',
          buttons: [tr('common.cancel'), tr('main.dl.saveViaTor')],
          defaultId: 0,
          cancelId: 0,
          title: tr('main.dl.torTitle'),
          message: tr('main.dl.torQuestion'),
          detail: tr('main.dl.torDetail', { name: filename }),
        });
        if (ask.response !== 1) {
          giveUp();
          return;
        }
      }

      if (isRiskyName(filename)) {
        const risk = await dialog.showMessageBox(win || undefined, {
          type: 'warning',
          buttons: [tr('common.cancel'), tr('main.dl.downloadAnyway')],
          defaultId: 0,
          cancelId: 0,
          title: tr('main.dl.riskyTitle'),
          message: tr('main.dl.riskyMessage', { name: filename }),
          detail: tr('main.dl.riskyDetail'),
        });
        if (risk.response !== 1) {
          giveUp();
          return;
        }
      }

      let savePath = '';
      const askWhere = tor || config.askWhere || wanted?.askWhere;
      if (askWhere) {
        const save = await dialog.showSaveDialog(win || undefined, {
          defaultPath: folderPath,
          title: tor ? tr('main.dl.saveTorTitle') : tr('main.dl.saveTitle'),
        });
        if (save.canceled || !save.filePath) {
          giveUp();
          return;
        }
        savePath = save.filePath;
      } else {
        savePath = folderPath;
      }

      if (ended === 'cancelled') return;

      const id = uid();
      const rec = {
        id,
        url,
        filename: path.basename(savePath),
        savePath,
        partPath,
        receivedBytes: 0,
        totalBytes,
        state: 'progressing',
        startedAt: Date.now(),
        speedBps: 0,
        canResume: false,
        tor,
        ephemeral,
        ...(opts.second ? { second: true } : {}),
        mime,
        risky: isRiskyName(filename),
      };
      records.set(id, rec);
      wanted?.resolve(id);
      if (ephemeral) ephemeralSessions.set(id, ses);
      const onDone = (state) => {
        liveItems.delete(id);
        rec.endedAt = Date.now();
        rec.canResume = false;
        if (state === 'completed') {
          rec.state = finalizePart(partPath, savePath) ? 'completed' : 'interrupted';
          rec.receivedBytes = rec.totalBytes || rec.receivedBytes;
        } else if (state === 'cancelled') {
          rec.state = 'cancelled';
          try {
            if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
          } catch {}
        } else {
          rec.state = 'interrupted';
        }
        if (!tor && !ephemeral) persistList();
        else if (rec.state === 'cancelled') {
          records.delete(id);
          ephemeralSessions.delete(id);
        }
        emit();
      };
      if (ended) {
        onDone(ended);
        return;
      }
      liveItems.set(id, item);
      if (!tor && !ephemeral) persistList();
      emit();

      let lastBytes = 0;
      let lastAt = Date.now();

      item.on('updated', (_e, state) => {
        const now = Date.now();
        const received = item.getReceivedBytes();
        const dt = Math.max(1, now - lastAt) / 1000;
        const speed = Math.max(0, (received - lastBytes) / dt);
        lastBytes = received;
        lastAt = now;
        rec.receivedBytes = received;
        rec.totalBytes = item.getTotalBytes() || rec.totalBytes;
        rec.speedBps = speed;
        rec.canResume = typeof item.canResume === 'function' ? item.canResume() : false;
        if (state === 'interrupted') rec.state = 'interrupted';
        else if (state === 'progressing') {
          rec.state = item.isPaused?.() ? 'paused' : 'progressing';
        }
        emit();
      });

      item.once('done', (_e, state) => {
        rec.receivedBytes = item.getReceivedBytes();
        rec.totalBytes = item.getTotalBytes() || rec.totalBytes;
        onDone(state);
      });

      item.resume();
    };
    run()
      .catch((err) => {
        console.error('[downloads] start', err);
        giveUp();
      })
      .finally(() => {
        if (!emptyTab || emptyTab.isDestroyed()) return;
        emptyTab.hostWebContents?.send('shell:downloads-only', emptyTab.id);
      });
  });
}

/** Still coming in. A paused one waits for the person, and closing Vio ends both. */
const activeCount = () =>
  [...records.values()].filter((r) => r.state === 'progressing' || r.state === 'paused').length;

function pause(id) {
  const item = liveItems.get(String(id));
  const rec = records.get(String(id));
  if (!item || !rec) return { ok: false };
  try {
    item.pause();
    rec.state = 'paused';
    emit();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function resume(id) {
  const item = liveItems.get(String(id));
  const rec = records.get(String(id));
  if (item && rec) {
    try {
      if (typeof item.canResume === 'function' && item.canResume()) {
        item.resume();
      } else {
        item.resume();
      }
      rec.state = 'progressing';
      emit();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }
  if (rec && !rec.tor && rec.url && /^https?:/i.test(rec.url)) {
    try {
      const { session } = require('electron');
      const ses = rec.ephemeral
        ? ephemeralSessions.get(String(id))
        : rec.second
          ? require('../lib/second-account.cjs').open()
          : session.fromPartition('persist:main');
      if (!ses) return { ok: false, error: tr('main.dl.noResume') };
      records.delete(String(id));
      ephemeralSessions.delete(String(id));
      persistList();
      emit();
      ses.downloadURL(rec.url);
      return { ok: true, restarted: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }
  return { ok: false, error: tr('main.dl.noResume') };
}

function cancel(id) {
  const item = liveItems.get(String(id));
  const rec = records.get(String(id));
  if (item) {
    try {
      item.cancel();
    } catch {}
  }
  if (rec) {
    rec.state = 'cancelled';
    rec.endedAt = Date.now();
    if (!rec.tor) persistList();
    else records.delete(String(id));
    emit();
  }
  return { ok: true };
}

function remove(id) {
  const rec = records.get(String(id));
  if (!rec) return { ok: false };
  if (liveItems.has(String(id))) cancel(id);
  records.delete(String(id));
  ephemeralSessions.delete(String(id));
  if (!rec.tor) persistList();
  emit();
  return { ok: true };
}

function clearCompleted(privateSession = null) {
  for (const [id, rec] of [...records.entries()]) {
    if (rec.tor || !visibleTo(rec, privateSession)) continue;
    if (rec.state === 'completed' || rec.state === 'cancelled') {
      records.delete(id);
      ephemeralSessions.delete(id);
    }
  }
  persistList();
  emit();
  return { ok: true };
}

function assertManagedPath(filePath) {
  const want = path.resolve(String(filePath || ''));
  for (const rec of records.values()) {
    if (rec.tor) continue;
    if (path.resolve(rec.savePath) === want) return true;
  }
  return false;
}

async function openFile(id) {
  const rec = records.get(String(id));
  if (!rec || rec.tor) return { ok: false, error: tr('main.dl.unavailable') };
  if (rec.state !== 'completed') return { ok: false, error: tr('main.dl.incomplete') };
  if (!assertManagedPath(rec.savePath)) return { ok: false, error: tr('main.dl.pathOutside') };
  const err = await shell.openPath(rec.savePath);
  return err ? { ok: false, error: err } : { ok: true };
}

function showInFolder(id) {
  const rec = records.get(String(id));
  if (!rec || rec.tor) return { ok: false, error: tr('main.dl.unavailable') };
  if (!assertManagedPath(rec.savePath) && rec.state === 'completed') {
    return { ok: false, error: tr('main.dl.pathOutside') };
  }
  const target = rec.state === 'completed' ? rec.savePath : rec.partPath || `${rec.savePath}.part`;
  if (!fs.existsSync(target) && !fs.existsSync(rec.savePath)) {
    return { ok: false, error: tr('main.dl.fileMissing') };
  }
  shell.showItemInFolder(fs.existsSync(rec.savePath) ? rec.savePath : target);
  return { ok: true };
}

/** The file itself goes to the bin of the system, and its row off the list. */
async function trashFile(id) {
  const rec = records.get(String(id));
  if (!rec || rec.tor || rec.state !== 'completed')
    return { ok: false, error: tr('main.dl.unavailable') };
  if (!fs.existsSync(rec.savePath)) return { ok: false, error: tr('main.dl.fileMissing') };
  try {
    await shell.trashItem(rec.savePath);
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
  return remove(id);
}

const icons = new Map();
/** The icon the system shows for this kind of file. */
async function fileIcon(id) {
  const rec = records.get(String(id));
  if (!rec || rec.tor || !fs.existsSync(rec.savePath)) return null;
  const ext = path.extname(rec.savePath).toLowerCase();
  const own = /^\.(exe|lnk|ico|msi|appimage)$/.test(ext);
  const key = own ? rec.savePath : ext;
  if (!icons.has(key)) {
    const icon = await app.getFileIcon(rec.savePath, { size: 'normal' }).catch(() => null);
    if (icons.size > 200) icons.clear();
    icons.set(key, icon && !icon.isEmpty() ? icon.toDataURL() : null);
  }
  return icons.get(key);
}

async function startDrag(id) {
  const rec = records.get(String(id));
  if (!rec || rec.tor || rec.state !== 'completed') return { ok: false };
  if (!assertManagedPath(rec.savePath)) return { ok: false };
  try {
    // A drag needs a picture that is not empty, or it does not start at all.
    let icon = await app.getFileIcon(rec.savePath).catch(() => null);
    if (!icon || icon.isEmpty()) icon = path.join(__dirname, '..', '..', 'build', 'vio-256.png');
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return { ok: false };
    win.webContents.startDrag({ file: rec.savePath, icon });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function setPushHandler(fn) {
  pushHandler = typeof fn === 'function' ? fn : null;
}

function init() {
  ensureConfig();
  fs.rmSync(path.join(app.getPath('userData'), 'tor-downloads'), { recursive: true, force: true });
  loadPersisted();
}

function forgetPrivateSession(ses) {
  for (const [id, owner] of [...ephemeralSessions]) {
    if (owner !== ses) continue;
    records.delete(id);
    ephemeralSessions.delete(id);
  }
  emit();
}

function wipeTorEntries() {
  for (const [id, rec] of [...records.entries()]) {
    if (rec.tor) {
      if (liveItems.has(id)) {
        try {
          liveItems.get(id)?.cancel();
        } catch {}
        liveItems.delete(id);
      }
      records.delete(id);
    }
  }
  emit();
}

module.exports = {
  activeCount,
  init,
  attachToSession,
  start,
  onUpdate: (fn) => updateListeners.add(fn),
  setPushHandler,
  list,
  getConfig,
  setConfig,
  pause,
  resume,
  cancel,
  remove,
  clearCompleted,
  openFile,
  showInFolder,
  trashFile,
  fileIcon,
  startDrag,
  wipeTorEntries,
  forgetPrivateSession,
  safeName,
  mayStart,
  isRiskyName,
  RISKY_EXT,
};
