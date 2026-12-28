'use strict';

const fs = require('node:fs');
const path = require('node:path');

function resolveManifestString(dir, value) {
  const s = String(value || '');
  const m = /^__MSG_([A-Za-z0-9_]+)__$/.exec(s);
  if (!m) return s;
  const key = m[1];
  let locale = 'en';
  try {
    const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    if (typeof mf.default_locale === 'string' && mf.default_locale) locale = mf.default_locale;
  } catch {}
  for (const loc of [locale, 'en', 'en_US', 'pl']) {
    try {
      const messages = JSON.parse(
        fs.readFileSync(path.join(dir, '_locales', loc, 'messages.json'), 'utf8'),
      );
      const entry = messages[key] || messages[key.toLowerCase()];
      if (entry && typeof entry.message === 'string' && entry.message) return entry.message;
    } catch {}
  }
  return s;
}

function pickIconRel(dir, raw) {
  const candidates = [];
  const collect = (icons) => {
    if (!icons || typeof icons !== 'object') return;
    for (const [size, p] of Object.entries(icons)) {
      const n = Number(size) || 0;
      if (typeof p === 'string' && p) candidates.push({ n, p: p.replace(/^\//, '') });
    }
  };
  collect(raw.icons);
  const action = raw.action || raw.browser_action;
  if (action && typeof action === 'object') collect(action.default_icon);
  candidates.sort((a, b) => b.n - a.n);
  for (const c of candidates) {
    if (fs.existsSync(path.join(dir, c.p))) return c.p;
  }
  for (const p of ['icon.png', 'icons/icon128.png', 'icons/icon48.png', 'img/icon128.png']) {
    if (fs.existsSync(path.join(dir, p))) return p;
  }
  return null;
}

// Chrome APIs Electron does not provide (or only partly), mapped to what the user loses. list() returns
// these as note codes; the UI shows one plain sentence per code (i18n: internal.extNote.*). Not a hard
// block, the rest of the extension keeps working.
const UNSUPPORTED_NOTES = [
  // declarativeNetRequest is not implemented; webRequest is only given to extensions in sessions
  // without listeners of the browser itself, and Vio always has some.
  {
    code: 'blocking',
    perms: ['declarativenetrequest', 'declarativenetrequestwithhostaccess', 'webrequestblocking'],
  },
  { code: 'offscreen', perms: ['offscreen'] },
  { code: 'nativeApp', perms: ['nativemessaging'] },
  { code: 'signIn', perms: ['identity', 'enterprise.deviceattributes'] },
  { code: 'sidePanel', perms: ['sidepanel'] },
  { code: 'tabAudio', perms: ['tabcapture', 'desktopcapture'] },
  { code: 'other', perms: ['debugger', 'proxy', 'userscripts', 'tabgroups', 'devtools'] },
];

function assessCompatibility(rec, _raw) {
  const perms = new Set(
    (rec.permissions || []).map((p) => String(p).toLowerCase().split('.')[0]),
  );
  const codes = [];
  for (const note of UNSUPPORTED_NOTES) {
    if (note.perms.some((p) => perms.has(p.split('.')[0]))) codes.push(note.code);
  }
  const uniq = [...new Set(codes)];
  return { limitedSupport: uniq.length > 0, warnings: uniq.slice(0, 3) };
}

function readManifest(dir) {
  const mf = path.join(dir, 'manifest.json');
  const raw = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const perms = [
    ...(Array.isArray(raw.permissions) ? raw.permissions : []),
    ...(Array.isArray(raw.host_permissions) ? raw.host_permissions : []),
    ...(Array.isArray(raw.optional_permissions) ? raw.optional_permissions : []),
    ...(Array.isArray(raw.optional_host_permissions) ? raw.optional_host_permissions : []),
  ].map(String);
  const nameRaw = String(raw.name || path.basename(dir));
  const iconRel = pickIconRel(dir, raw);
  return {
    name: resolveManifestString(dir, nameRaw),
    version: String(raw.version || '0'),
    manifestVersion: Number(raw.manifest_version) || 2,
    permissions: [...new Set(perms)],
    key: typeof raw.key === 'string' ? raw.key : null,
    iconRel,
    raw,
  };
}

function iconDataUrl(dir, iconRel) {
  if (!dir || !iconRel) return null;
  try {
    const abs = path.join(dir, iconRel);
    if (!fs.existsSync(abs)) return null;
    const buf = fs.readFileSync(abs);
    if (buf.length > 512 * 1024) return null;
    const ext = path.extname(abs).toLowerCase();
    const mime =
      ext === '.svg'
        ? 'image/svg+xml'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

module.exports = { readManifest, assessCompatibility, iconDataUrl };
