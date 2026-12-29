'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');

/**
 * Some sites (Messenger without "keep me signed in") sign you in with a cookie that lasts until the
 * browser is closed. Other browsers bring those back together with the tabs of the last session, so Vio
 * does too. Only for normal tabs, and only while Vio opens the previous tabs at start.
 */
const SAVE_MS = 1500;

function toRecord(c) {
  const { name, value, domain, hostOnly, secure, httpOnly, sameSite } = c;
  const host = String(domain || '').replace(/^\./, '');
  return {
    url: `http${secure ? 's' : ''}://${host}${c.path || '/'}`,
    name,
    value,
    path: c.path,
    secure,
    httpOnly,
    sameSite,
    ...(hostOnly ? {} : { domain }),
  };
}

function createStore(name) {
  let ses = null;
  let on = null;
  let timer = null;

  const file = () => path.join(app.getPath('userData'), name);

  function forget() {
    clearTimeout(timer);
    timer = null;
    fs.rmSync(file(), { force: true });
  }

  async function save() {
    timer = null;
    if (!on || !ses) return;
    const list = (await ses.cookies.get({})).filter((c) => c.session).map(toRecord);
    if (!on) return;
    const text = JSON.stringify(list);
    // Without a system keyring the file is as readable as the cookie database next to it.
    const data = safeStorage.isEncryptionAvailable()
      ? Buffer.concat([Buffer.from('e'), safeStorage.encryptString(text)])
      : Buffer.from(`p${text}`);
    writeAtomicSync(file(), data, { mode: 0o600 });
  }

  /** Before the first page loads. */
  async function restore(session) {
    ses = session;
    let list = [];
    try {
      const data = fs.readFileSync(file());
      const body = data.subarray(1);
      list = JSON.parse(data[0] === 101 ? safeStorage.decryptString(body) : body.toString());
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn('[session-cookies]', err && err.message);
    }
    await Promise.all(list.map((c) => ses.cookies.set(c).catch(() => {})));
    ses.cookies.on('changed', (_e, cookie) => {
      if (on && cookie.session && !timer) {
        timer = setTimeout(() => save().catch((err) => console.warn('[session-cookies]', err.message)), SAVE_MS);
      }
    });
  }

  function setEnabled(value) {
    if (on === Boolean(value)) return;
    on = Boolean(value);
    if (on) void save().catch(() => {});
    else forget();
  }

  return { restore, setEnabled, save };
}

const main = createStore('session-cookies.bin');
const second = createStore('session-cookies-second.bin');

module.exports = {
  ...main,
  second,
  setEnabled(value) {
    main.setEnabled(value);
    second.setEnabled(value);
  },
};
