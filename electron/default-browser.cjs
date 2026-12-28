'use strict';

const { execFile } = require('node:child_process');
const { app, shell } = require('electron');

const PROG_ID = 'VioHTML';
const DESKTOP = 'vio.desktop';

const run = (cmd, args) =>
  new Promise((resolve) => {
    // The AppImage's own libraries would break the system tools.
    const env = { ...process.env };
    delete env.LD_LIBRARY_PATH;
    execFile(cmd, args, { env, timeout: 5000, windowsHide: true }, (err, out) =>
      resolve(err ? null : String(out)),
    );
  });

/** Windows and packaged Linux builds. A flatpak cannot read or change this from its sandbox. */
const supported = () =>
  app.isPackaged && (process.platform === 'win32' || (process.platform === 'linux' && !process.env.FLATPAK_ID));

async function isDefault() {
  if (process.platform === 'linux') {
    return (await run('xdg-settings', ['get', 'default-web-browser']))?.trim() === DESKTOP;
  }
  const key = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';
  return Boolean((await run('reg', ['query', key, '/v', 'ProgId']))?.includes(PROG_ID));
}

async function status() {
  return supported() ? { supported: true, isDefault: await isDefault() } : { supported: false, isDefault: false };
}

/** Linux changes it at once. Windows lets only the user do it, so its settings open on Vio's page. */
async function makeDefault() {
  if (!supported()) return { ok: false };
  if (process.platform === 'win32') {
    await shell.openExternal('ms-settings:defaultapps?registeredAppUser=Vio');
    return { ok: true, opened: true };
  }
  await run('xdg-settings', ['set', 'default-web-browser', DESKTOP]);
  return { ok: await isDefault() };
}

module.exports = { status, makeDefault };
