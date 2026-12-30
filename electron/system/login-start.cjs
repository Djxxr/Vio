'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

/** A flatpak cannot do it from its sandbox. */
const supported = () =>
  app.isPackaged &&
  (process.platform === 'win32' || (process.platform === 'linux' && !process.env.FLATPAK_ID));

const entryFile = () =>
  path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
    'autostart',
    'vio.desktop',
  );
const quoteExec = (p) => `"${p.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%')}"`;

function entry(program) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Vio',
    `Exec=${quoteExec(program)}`,
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

function status() {
  if (!supported()) return { supported: false, on: false };
  const on =
    process.platform === 'win32'
      ? app.getLoginItemSettings().openAtLogin
      : fs.existsSync(entryFile());
  return { supported: true, on };
}

function set(on) {
  if (!supported()) return status();
  if (process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: on === true });
  else if (on === true) {
    fs.mkdirSync(path.dirname(entryFile()), { recursive: true });
    fs.writeFileSync(entryFile(), entry(process.env.APPIMAGE || process.execPath));
  } else fs.rmSync(entryFile(), { force: true });
  return status();
}

module.exports = { status, set, entry };
