'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const quoteExec = (p) => `"${p.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%')}"`;

/** The program an existing menu entry starts, or ''. */
function entryTarget(text) {
  const exec = /^Exec=(?:"((?:[^"\\]|\\.)*)"|(\S+))/m.exec(text);
  return exec ? (exec[1] || exec[2] || '').replace(/\\(.)/g, '$1').replace(/%%/g, '%') : '';
}

/**
 * An AppImage is a single file, so nothing puts Vio in the app menu, and on Wayland the taskbar
 * takes the icon only from there. An entry of another Vio that still exists is left alone.
 */
function addToMenu({ appImage, icon, comment, dataDir }) {
  const data = dataDir || process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const file = path.join(data, 'applications', 'vio.desktop');
  const iconFile = path.join(data, 'icons', 'hicolor', '512x512', 'apps', 'vio.png');

  let current = '';
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {}
  const target = entryTarget(current);
  if (target && target !== appImage && fs.existsSync(target)) return false;
  if (target === appImage && fs.existsSync(iconFile) && current.includes('[Desktop Action ')) return false;

  fs.mkdirSync(path.dirname(iconFile), { recursive: true });
  fs.writeFileSync(iconFile, fs.readFileSync(icon));
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Vio',
    `Comment=${comment}`,
    `Exec=${quoteExec(appImage)} %U`,
    `Icon=${iconFile}`,
    'Terminal=false',
    'Categories=Network;WebBrowser;',
    'MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;',
    'StartupWMClass=vio',
    'StartupNotify=true',
    'Actions=new-window;private-window;',
    '',
    '[Desktop Action new-window]',
    'Name=New window',
    'Name[pl]=Nowe okno',
    `Exec=${quoteExec(appImage)} --new-window`,
    '',
    '[Desktop Action private-window]',
    'Name=New private window',
    'Name[pl]=Nowe okno prywatne',
    `Exec=${quoteExec(appImage)} --private-window`,
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entry, { mode: 0o755 });

  const env = { ...process.env };
  delete env.LD_LIBRARY_PATH;
  const run = (cmd, args) => execFile(cmd, args, { env, timeout: 10_000 }, () => {});
  run('update-desktop-database', [path.dirname(file)]);
  run('kbuildsycoca6', []);
  // GNOME, Cinnamon and MATE show this icon on the AppImage file itself.
  run('gio', ['set', appImage, 'metadata::custom-icon', `file://${encodeURI(iconFile)}`]);
  return true;
}

module.exports = { addToMenu, entryTarget };
