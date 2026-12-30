'use strict';

// Sites and proxies that ask for a name and a password by themselves (routers, work pages). Electron
// refuses for the person when nobody handles it, so those pages could not be opened at all.

const { BrowserWindow } = require('electron');

const pending = new Map();
/** A proxy asks for every request and every kind of tab; one answer lasts until Vio is closed. */
const proxies = new Map();
const goingTo = new WeakMap();
const tries = new WeakMap();
let nextId = 0;

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

/** A picture from another site must not make a page ask for a password in its name. */
function isOwn(wc, details) {
  const asked = originOf(details.url);
  return Boolean(asked) && (asked === goingTo.get(wc) || asked === originOf(wc.getURL()));
}

function settle(id, answer) {
  const ask = pending.get(id);
  if (!ask) return false;
  pending.delete(id);
  ask.off();
  if (answer) ask.callback(answer.name, answer.password);
  else ask.callback();
  if (!ask.host.isDestroyed()) ask.host.send('shell:login-ask', { askId: id, cancel: true });
  return true;
}

function ask(wc, host, info, callback) {
  const id = `login-${++nextId}`;
  const leave = (details) => {
    if (details?.isMainFrame && !details.isSameDocument) settle(id, null);
  };
  const gone = () => settle(id, null);
  wc.on('did-start-navigation', leave);
  wc.once('destroyed', gone);
  pending.set(id, {
    host,
    callback,
    off() {
      if (wc.isDestroyed()) return;
      wc.removeListener('did-start-navigation', leave);
      wc.removeListener('destroyed', gone);
    },
  });
  host.send('shell:login-ask', { askId: id, ...info });
  return id;
}

function onLogin(event, wc, details, auth, callback, activeWindow) {
  const proxyKey = auth.isProxy ? `${auth.host}:${auth.port}` : '';
  const known = proxies.get(proxyKey);
  if (known) {
    event.preventDefault();
    // The same answer twice in a row was a wrong one.
    if (Date.now() - known.usedAt > 1500 || details.firstAuthAttempt) {
      known.usedAt = Date.now();
      callback(known.name, known.password);
      return;
    }
    proxies.delete(proxyKey);
  }
  if (!wc || wc.isDestroyed()) return;
  if (!auth.isProxy && !isOwn(wc, details)) return;
  const win = BrowserWindow.fromWebContents(wc.hostWebContents || wc) || activeWindow();
  const host = wc.hostWebContents || win?.webContents;
  if (!host || host.isDestroyed()) return;
  const count = (tries.get(wc) || 0) + 1;
  tries.set(wc, count);
  if (!known) event.preventDefault();
  ask(
    wc,
    host,
    {
      host: `${auth.host}${auth.port && ![80, 443].includes(auth.port) ? `:${auth.port}` : ''}`,
      proxy: Boolean(auth.isProxy),
      again: count > 1,
      insecure: !auth.isProxy && /^http:/i.test(details.url),
      webContentsId: wc.id,
    },
    (name, password) => {
      if (name === undefined) {
        tries.delete(wc);
        callback();
        return;
      }
      if (proxyKey) proxies.set(proxyKey, { name, password, usedAt: Date.now() });
      callback(name, password);
    },
  );
}

/** The answer has to come from the window that was asked. */
function respond(sender, id, answer) {
  if (pending.get(String(id))?.host !== sender) return false;
  const ok = typeof answer?.name === 'string' && typeof answer?.password === 'string';
  return settle(
    String(id),
    ok ? { name: answer.name.slice(0, 1000), password: answer.password.slice(0, 1000) } : null,
  );
}

function attach(app, activeWindow) {
  app.on('login', (event, wc, details, auth, callback) =>
    onLogin(event, wc, details, auth, callback, activeWindow),
  );
}

/** Remembers where a tab is going: its address changes only after the answer. */
function watch(wc) {
  wc.on('did-start-navigation', (details) => {
    if (details?.isMainFrame && !details.isSameDocument) goingTo.set(wc, originOf(details.url));
  });
  // Pages of a company often send the person on to another address that asks.
  wc.on('did-redirect-navigation', (details) => {
    if (details?.isMainFrame) goingTo.set(wc, originOf(details.url));
  });
  wc.on('did-navigate', () => tries.delete(wc));
}

module.exports = { attach, watch, respond, onLogin };
