'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROMIUM = {
  win32: [
    ['Chrome', 'local', 'Google/Chrome/User Data'],
    ['Brave', 'local', 'BraveSoftware/Brave-Browser/User Data'],
    ['Edge', 'local', 'Microsoft/Edge/User Data'],
    ['Vivaldi', 'local', 'Vivaldi/User Data'],
    ['Chromium', 'local', 'Chromium/User Data'],
    ['Opera', 'roaming', 'Opera Software/Opera Stable'],
    ['Opera GX', 'roaming', 'Opera Software/Opera GX Stable'],
  ],
  linux: [
    ['Chrome', 'config', 'google-chrome'],
    ['Chrome', 'home', '.var/app/com.google.Chrome/config/google-chrome'],
    ['Brave', 'config', 'BraveSoftware/Brave-Browser'],
    ['Brave', 'home', '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser'],
    ['Brave', 'home', 'snap/brave/current/.config/BraveSoftware/Brave-Browser'],
    ['Edge', 'config', 'microsoft-edge'],
    ['Edge', 'home', '.var/app/com.microsoft.Edge/config/microsoft-edge'],
    ['Vivaldi', 'config', 'vivaldi'],
    ['Vivaldi', 'home', '.var/app/com.vivaldi.Vivaldi/config/vivaldi'],
    ['Chromium', 'config', 'chromium'],
    ['Chromium', 'home', '.var/app/org.chromium.Chromium/config/chromium'],
    ['Chromium', 'home', 'snap/chromium/common/chromium'],
    ['Opera', 'config', 'opera'],
    ['Opera', 'home', '.var/app/com.opera.Opera/config/opera'],
  ],
};

const FIREFOX = {
  win32: [
    ['Firefox', 'roaming', 'Mozilla/Firefox'],
    ['Zen', 'roaming', 'zen'],
    ['LibreWolf', 'roaming', 'librewolf'],
    ['Waterfox', 'roaming', 'Waterfox'],
  ],
  linux: [
    ['Firefox', 'home', '.mozilla/firefox'],
    ['Firefox', 'config', 'mozilla/firefox'],
    ['Firefox', 'home', '.var/app/org.mozilla.firefox/.mozilla/firefox'],
    ['Firefox', 'home', 'snap/firefox/common/.mozilla/firefox'],
    ['Zen', 'home', '.zen'],
    ['Zen', 'home', '.var/app/app.zen_browser.zen/.zen'],
    ['LibreWolf', 'home', '.librewolf'],
    ['LibreWolf', 'home', '.var/app/io.gitlab.librewolf-community/.librewolf'],
    ['Waterfox', 'home', '.waterfox'],
  ],
};

function baseDirs(env = process.env, home = os.homedir()) {
  return {
    home,
    local: env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
    roaming: env.APPDATA || path.join(home, 'AppData', 'Roaming'),
    // In a flatpak this variable points into the sandbox, not at the folder of other programs.
    config: (!env.FLATPAK_ID && env.XDG_CONFIG_HOME) || path.join(home, '.config'),
  };
}

const exists = (...parts) => fs.existsSync(path.join(...parts));

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function chromiumProfiles(browser, root) {
  const names = readJson(path.join(root, 'Local State'))?.profile?.info_cache || {};
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^(Default|Profile \d+)$/.test(d.name))
    .map((d) => d.name);
  // Opera keeps the first profile right in its own folder.
  if (exists(root, 'Bookmarks') || exists(root, 'History')) dirs.unshift('');
  return dirs
    .map((name) => ({ dir: path.join(root, name), name: names[name]?.name || name || 'Default' }))
    .filter(({ dir }) => exists(dir, 'Bookmarks') || exists(dir, 'History'))
    .map(({ dir, name }) => ({ kind: 'chromium', browser, profile: name, dir }));
}

function firefoxProfiles(browser, root) {
  const ini = fs.readFileSync(path.join(root, 'profiles.ini'), 'utf8');
  const out = [];
  for (const section of ini.split(/^\[/m)) {
    if (!/^Profile\d+\]/.test(section)) continue;
    const value = (key) => new RegExp(`^${key}=(.*)$`, 'm').exec(section)?.[1].trim();
    const rel = value('Path');
    if (!rel) continue;
    const dir = value('IsRelative') === '0' ? rel : path.join(root, rel);
    if (exists(dir, 'places.sqlite')) {
      out.push({ kind: 'firefox', browser, profile: value('Name') || path.basename(dir), dir });
    }
  }
  return out;
}

/** Browsers of this user that hold something to import, each profile on its own. */
function listProfiles({ platform = process.platform, env, home } = {}) {
  const base = baseDirs(env, home);
  const found = [];
  const collect = (list, read) => {
    for (const [browser, from, rel] of list || []) {
      try {
        found.push(...read(browser, path.join(base[from], ...rel.split('/'))));
      } catch {}
    }
  };
  collect(CHROMIUM[platform], chromiumProfiles);
  collect(FIREFOX[platform], firefoxProfiles);
  return found.map((p) => ({
    ...p,
    id: p.dir,
    many: found.filter((x) => x.browser === p.browser).length > 1,
  }));
}

module.exports = { listProfiles };
