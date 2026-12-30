'use strict';

// The microphone and the camera chosen in the settings. Electron always gives a page the first ones and
// has no setting for it, so the page is helped to ask for the chosen one. Nothing is added to pages while
// everything is left to the system.

const fs = require('node:fs');
const path = require('node:path');
const { app, webFrameMain } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const preferDevices = require('./prefer-devices.cjs');

const PRELOAD = path.join(__dirname, 'devices-preload.cjs');
const file = () => path.join(app.getPath('userData'), 'media-devices.json');
const label = (v) => (typeof v === 'string' ? v.slice(0, 300) : '');

let chosen = null;
/** Sessions of ordinary and private tabs; Tor has no devices at all. */
const sessions = new Set();

/** Names, because every site sees different ids of the same device. */
function get() {
  if (chosen) return chosen;
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file(), 'utf8')) || {};
  } catch {}
  chosen = { audio: label(raw.audio), video: label(raw.video) };
  return chosen;
}

const isChosen = () => Boolean(get().audio || get().video);

const preloads = new WeakMap();

function apply(ses) {
  const id = preloads.get(ses);
  if (isChosen() && !id) {
    preloads.set(ses, ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD }));
  } else if (!isChosen() && id) {
    ses.unregisterPreloadScript(id);
    preloads.delete(ses);
  }
}

function attach(ses) {
  sessions.add(ses);
  apply(ses);
}

function set(next) {
  chosen = { audio: label(next?.audio), video: label(next?.video) };
  writeAtomicSync(file(), JSON.stringify(chosen), { mode: 0o600 });
  sessions.forEach(apply);
  return chosen;
}

/** Preloads run only in the page itself, and video calls often sit in a frame of it. */
function helpFrames(contents) {
  contents.on('did-frame-navigate', (_event, url, _code, _status, isMain, processId, routingId) => {
    const code = !isMain && /^https?:/i.test(url) && pageCode(contents.session);
    if (!code) return;
    webFrameMain
      .fromId(processId, routingId)
      ?.executeJavaScript(code)
      .catch(() => {});
  });
}

const pageCode = (ses) =>
  isChosen() && sessions.has(ses) ? `(${preferDevices})(${JSON.stringify(get())})` : '';

module.exports = { get, set, attach, helpFrames, pageCode };
