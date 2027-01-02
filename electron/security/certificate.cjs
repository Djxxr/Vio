'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dataFile } = require('../lib/data-file.cjs');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { app } = require('electron');
const { mayWriteToDisk } = require('../lib/ephemeral-session.cjs');

const pending = new Map();

let trusted = new Set();

// Accepted without "remember": valid until Vio closes, per session (private stays private).
const sessionTrusted = new WeakMap();

function storePath() {
  return dataFile(app.getPath('userData'), 'cert-exceptions.json');
}

function loadTrusted() {
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    // The old format (`hosts`) trusted any certificate of a host, so it is not carried over.
    trusted = new Set((Array.isArray(raw?.certificates) ? raw.certificates : []).map(String));
  } catch {
    trusted = new Set();
  }
}

function saveTrusted() {
  try {
    writeAtomicSync(storePath(), JSON.stringify({ certificates: [...trusted] }, null, 2), {
      mode: 0o600,
    });
  } catch (e) {
    console.warn('[cert] save', e);
  }
}

function hostFromUrl(url) {
  try {
    return new URL(String(url || '')).host.toLowerCase();
  } catch {
    return '';
  }
}

function init() {
  loadTrusted();
}

function attachCertificateHandler(guestWc, opts = {}) {
  if (!guestWc || guestWc.isDestroyed() || guestWc.__djxxrCertHook) return;
  guestWc.__djxxrCertHook = true;

  guestWc.on('certificate-error', (event, url, error, certificate, answer, isMainFrame) => {
    event.preventDefault();
    // Electron 45 reads the address once more after this event, and an answer given at once has already
    // freed it: the whole program went down (electron/electron#55799).
    const callback = (proceed) => setImmediate(() => answer(proceed));
    const host = hostFromUrl(url);
    const key = host && certificate?.fingerprint ? `${host} ${certificate.fingerprint}` : '';
    if (key && (trusted.has(key) || sessionTrusted.get(guestWc.session)?.has(key))) {
      callback(true);
      return;
    }
    // Images, scripts and frames with a bad certificate are dropped without a question.
    if (isMainFrame === false) {
      callback(false);
      return;
    }
    const id = guestWc.id;
    settle(id, false);
    pending.set(id, { callback, key, wc: guestWc });
    const win = opts.getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send('shell:certificate-error', {
        webContentsId: id,
        url: String(url || ''),
        host,
        error: String(error || ''),
        issuer: certificate?.issuerName || certificate?.subjectName || '',
        tor: Boolean(opts.torMode),
      });
    } else {
      settle(id, false);
    }
  });

  const wcId = guestWc.id;
  guestWc.on('destroyed', () => settle(wcId, false));
}

function settle(id, proceed) {
  const p = pending.get(id);
  if (!p) return null;
  pending.delete(id);
  p.callback(proceed);
  return p;
}

function respond(webContentsId, proceed, remember) {
  const p = pending.get(Number(webContentsId));
  if (!p) return { ok: false, error: 'no-pending' };
  if (proceed && p.key && !p.wc.isDestroyed()) {
    // Private and Tor windows never leave the visited host on disk.
    if (remember && mayWriteToDisk(p.wc)) {
      trusted.add(p.key);
      saveTrusted();
    } else {
      const ses = p.wc.session;
      if (!sessionTrusted.has(ses)) sessionTrusted.set(ses, new Set());
      sessionTrusted.get(ses).add(p.key);
    }
  }
  settle(Number(webContentsId), Boolean(proceed));
  return { ok: true };
}

module.exports = {
  init,
  attachCertificateHandler,
  respond,
};
