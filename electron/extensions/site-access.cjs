'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { isSite, isBroad, covers, narrow, matchesUrl } = require('./match-patterns.cjs');

// Chromium takes the access of an extension from its manifest, and Electron has no other way to change
// it. So the extension runs with a manifest that holds what the user allowed, and the one it came with
// stays next to it.
const ORIGINAL = 'manifest.original.json';

const list = (v) => (Array.isArray(v) ? v.map(String) : []);

/** The hosts the extension has from the start. */
const hostsOf = (raw) =>
  raw.manifest_version === 3 ? list(raw.host_permissions) : list(raw.permissions).filter(isSite);

function wantsAllSites(raw) {
  const scripts = (raw.content_scripts || []).flatMap((c) => list(c.matches));
  return [...hostsOf(raw), ...scripts].some(isBroad);
}

/** Everything the extension may use without asking again: permissions and sites. */
const reachOf = (raw, granted) => [
  ...new Set([
    ...list(raw.permissions),
    ...hostsOf(raw),
    ...(raw.content_scripts || []).flatMap((c) => list(c.matches)),
    ...list(granted),
  ]),
];

/** @param {{ granted?: string[], sites?: string[] | null }} access `sites`: only there, null: everywhere */
function effectiveManifest(raw, access) {
  const out = structuredClone(raw);
  const granted = list(access.granted);
  const optional = [...list(raw.optional_permissions), ...list(raw.optional_host_permissions)];
  const extra = granted.filter(
    (p) =>
      optional.includes(p) ||
      (isSite(p) &&
        [...optional, ...list(raw.permissions)].some((o) => covers(o, p) || o === 'activeTab')),
  );
  if (extra.length) {
    out.permissions = [...new Set([...list(raw.permissions), ...extra.filter((p) => !isSite(p))])];
    const hostKey = raw.manifest_version === 3 ? 'host_permissions' : 'permissions';
    out[hostKey] = [...new Set([...list(out[hostKey]), ...extra.filter(isSite)])];
    for (const key of ['optional_permissions', 'optional_host_permissions']) {
      if (raw[key]) out[key] = list(raw[key]).filter((p) => !extra.includes(p));
    }
  }
  if (Array.isArray(access.sites)) {
    const cut = (patterns) => [
      ...new Set(
        list(patterns).flatMap((p) => (isSite(p) && isBroad(p) ? narrow(p, access.sites) : [p])),
      ),
    ];
    for (const key of ['permissions', 'host_permissions']) if (out[key]) out[key] = cut(out[key]);
    if (out.content_scripts) {
      out.content_scripts = out.content_scripts
        .map((c) => ({ ...c, matches: cut(c.matches) }))
        .filter((c) => c.matches.length);
    }
  }
  return out;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** The manifest the extension came with. */
function originalManifest(dir) {
  const kept = path.join(dir, ORIGINAL);
  return readJson(fs.existsSync(kept) ? kept : path.join(dir, 'manifest.json'));
}

/** Writes the manifest the extension runs with. */
function applyAccess(dir, access) {
  const file = path.join(dir, 'manifest.json');
  const kept = path.join(dir, ORIGINAL);
  const raw = originalManifest(dir);
  const next = effectiveManifest(raw, access);
  const plain = JSON.stringify(next) === JSON.stringify(raw);
  if (plain && !fs.existsSync(kept)) return;
  if (!fs.existsSync(kept)) fs.copyFileSync(file, kept);
  writeAtomicSync(file, JSON.stringify(next, null, 2));
}

// What the user allowed a running extension just now: its manifest has it from the next load on.
const justGranted = new Map();
const noteGranted = (id, list) => justGranted.set(id, [...(justGranted.get(id) || []), ...list]);
const permissionsOf = (extension) =>
  [...list(extension?.manifest?.permissions), ...(justGranted.get(extension?.id) || [])].filter(
    (p) => !isSite(p),
  );
const allowedHosts = (extension) => [
  ...hostsOf(extension?.manifest || {}),
  ...(justGranted.get(extension?.id) || []).filter(isSite),
];
const hasPermission = (extension, name) => permissionsOf(extension).includes(name);
const mayReach = (extension, url) => allowedHosts(extension).some((p) => matchesUrl(p, url));

module.exports = {
  noteGranted,
  forgetGranted: (id) => justGranted.delete(id),
  permissionsOf,
  allowedHosts,
  hasPermission,
  mayReach,
  ORIGINAL,
  reachOf,
  applyAccess,
  effectiveManifest,
  originalManifest,
  wantsAllSites,
  hostsOf,
};
