'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/** Polish system language → 'pl', anything else → 'en'. */
function detectSystemLocale() {
  try {
    if (!app) return 'en';
    const langs =
      typeof app.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : [];
    const first = (langs && langs[0]) || (app.isReady() ? app.getLocale() : '') || '';
    return /^pl(?:[-_]|$)/i.test(String(first)) ? 'pl' : 'en';
  } catch {
    return 'en';
  }
}

/** @param {unknown} setting 'auto' | 'pl' | 'en' */
function resolveLocale(setting) {
  if (setting === 'pl' || setting === 'en') return setting;
  return detectSystemLocale();
}

/** @type {'pl'|'en'} */
let current = 'en';

/** @type {Record<string, unknown>|null} */
let catalog = null;

function catalogsDir() {
  let appPath = '';
  try {
    appPath = app && typeof app.getAppPath === 'function' ? app.getAppPath() : '';
  } catch {
    /* plain node (tests): no app */
  }
  const candidates = [path.join(__dirname, '..', '..', 'src', 'i18n', 'locales')];
  if (appPath) {
    candidates.push(path.join(appPath, 'src', 'i18n', 'locales'), path.join(appPath, 'dist', 'locales'));
  }
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'locales'));
  for (const dir of candidates) {
    try {
      if (dir && fs.existsSync(path.join(dir, 'en.json'))) return dir;
    } catch {
      /* */
    }
  }
  return candidates[0];
}

/**
 * @param {Record<string, unknown>} dict
 * @param {string} key
 */
function lookup(dict, key) {
  if (!key || !dict) return undefined;
  if (typeof dict[key] === 'string') return dict[key];
  const parts = key.split('.');
  let cur = dict;
  for (const p of parts) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return typeof cur === 'string' ? cur : undefined;
}

/**
 * @param {string} template
 * @param {Record<string, string|number>|undefined} params
 */
function interpolate(template, params) {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) =>
    params[k] == null ? '' : String(params[k]),
  );
}

function loadCatalog(locale) {
  const lang = locale === 'pl' ? 'pl' : 'en';
  const file = path.join(catalogsDir(), `${lang}.json`);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    console.error('[locale] load failed', file, e && e.message);
    if (lang !== 'en') {
      try {
        return JSON.parse(fs.readFileSync(path.join(catalogsDir(), 'en.json'), 'utf8'));
      } catch {
        /* */
      }
    }
    return {};
  }
}

/**
 * @param {'auto'|'pl'|'en'} locale
 */
function setAppLocale(locale) {
  current = resolveLocale(locale);
  catalog = loadCatalog(current);
  return current;
}

function getAppLocale() {
  return current;
}

/**
 * @param {string} key
 * @param {Record<string, string|number>} [params]
 */
function t(key, params) {
  if (!catalog) catalog = loadCatalog(current);
  let s = lookup(catalog, key);
  if (s == null && current !== 'en') {
    s = lookup(loadCatalog('en'), key);
  }
  if (s == null) return key;
  return interpolate(s, params);
}

module.exports = {
  setAppLocale,
  detectSystemLocale,
  resolveLocale,
  getAppLocale,
  t,
  loadCatalog,
};
