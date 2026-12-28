'use strict';

const { desktopCapturer } = require('electron');

const ASK_MS = 120_000;
/** After consent the page must take the picture through the picker's choice at once. */
const TAKE_MS = 500;

/** askId → { settle, sources, host } */
const asks = new Map();
/** webContents → choice waiting for its getDisplayMedia request */
const chosen = new Map();
let send = null;

/** `fn(message, host)` shows the picker in the window that holds the page. */
function setScreenAskHandler(fn) {
  send = fn;
}

async function listSources() {
  const list = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 200 },
    fetchWindowIcons: true,
  });
  return list.map((s) => ({
    source: { id: s.id, name: s.name },
    shown: {
      id: s.id,
      name: s.name,
      screen: s.id.startsWith('screen:'),
      picture: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL(),
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : '',
    },
  }));
}

/**
 * The question behind every request for the screen. Electron asks for permission first and only then for
 * the source, and it does not say whether the page called getDisplayMedia or used the old getUserMedia way,
 * which takes any screen without asking. So the choice is made here, and a page that does not come for it
 * straight away is reloaded, which ends its recording.
 */
async function askForScreen(wc, details, sources = listSources) {
  if (!send || !wc || wc.isDestroyed() || details?.isMainFrame === false) return false;
  if (chosen.has(wc) || [...asks.values()].some((a) => a.wc === wc)) return false;
  const askId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const host = wc.hostWebContents || null;
  let list;
  const picked = await new Promise((resolve) => {
    const onNavigate = (d) => {
      if (d?.isMainFrame && !d.isSameDocument) settle(null);
    };
    const onDestroyed = () => settle(null);
    const timer = setTimeout(() => settle(null), ASK_MS);
    function settle(choice) {
      if (!asks.delete(askId)) return;
      clearTimeout(timer);
      wc.removeListener('did-start-navigation', onNavigate);
      wc.removeListener('destroyed', onDestroyed);
      send({ askId, cancel: true }, host);
      resolve(choice);
    }
    asks.set(askId, { settle, wc, host });
    wc.on('did-start-navigation', onNavigate);
    wc.once('destroyed', onDestroyed);
    sources().then(
      (found) => {
        list = found;
        if (!asks.has(askId)) return;
        if (!found.length) settle(null);
        else send({ askId, origin: originOf(wc), sources: found.map((s) => s.shown) }, host);
      },
      () => settle(null),
    );
  });
  const hit = picked && list?.find((s) => s.source.id === picked.id);
  if (!hit || wc.isDestroyed()) return false;
  const timer = setTimeout(() => {
    chosen.delete(wc);
    if (!wc.isDestroyed()) wc.reload();
  }, TAKE_MS);
  chosen.set(wc, { source: hit.source, audio: picked.audio, timer });
  return true;
}

function originOf(wc) {
  try {
    return new URL(wc.getURL()).origin;
  } catch {
    return '';
  }
}

/** Only the window that shows the question may answer it. */
function respond(sender, askId, choice) {
  const ask = asks.get(String(askId || ''));
  if (!ask || (ask.host && ask.host !== sender)) return { ok: false };
  ask.settle(choice && typeof choice.id === 'string' ? { id: choice.id, audio: choice.audio === true } : null);
  return { ok: true };
}

function takeChoice(wc) {
  const hit = wc && chosen.get(wc);
  if (!hit) return null;
  clearTimeout(hit.timer);
  chosen.delete(wc);
  return hit;
}

function attachScreenShare(ses) {
  if (typeof ses.setDisplayMediaRequestHandler !== 'function') return;
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const { webContents } = require('electron');
    const hit = takeChoice(request.frame ? webContents.fromFrame(request.frame) : null);
    if (!hit) {
      callback({});
      return;
    }
    // Only Windows can share the sound of the computer.
    const withSound = hit.audio && request.audioRequested && process.platform === 'win32';
    callback({ video: hit.source, ...(withSound ? { audio: 'loopback' } : {}) });
  });
}

module.exports = { setScreenAskHandler, askForScreen, respond, attachScreenShare, takeChoice };
