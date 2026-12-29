'use strict';

/**
 * Password vault. One file, AES-256-GCM, key from the master password (scrypt, N=2^17).
 * Everything here runs in the main process; pages never see this module, only the values
 * that the user picks for them (see autofill-preload.cjs).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const electron = require('electron');

const { t: tr } = require('../lib/locale.cjs');
const { siteOf } = require('../lib/site.cjs');
const csv = require('./password-csv.cjs');
const generator = require('./password-generator.cjs');
const strengthLib = require('./password-strength.cjs');
const totp = require('./totp.cjs');
const { findLeaked } = require('./password-breaches.cjs');

const { app, safeStorage, powerMonitor, clipboard } = electron;
const scrypt = promisify(crypto.scrypt);

const MAGIC = 'DXPW';
const VERSION = 2;
/** v1 used N=16384; v2 raises cost. Migration on unlock. */
const SCRYPT_V1 = { N: 16384, r: 8, p: 1, keyLen: 32 };
const SCRYPT = { N: 131072, r: 8, p: 1, keyLen: 32 };
const CLIPBOARD_CLEAR_MS = 30_000;
const DEFAULT_IDLE_MIN = 15;
const MASTER_MIN_CHARS = 10;
/** Out of 5: "good". The vault file can be copied and guessed at offline. */
const MASTER_MIN_SCORE = 3;
const PENDING_SAVE_MS = 5 * 60_000;
const OLD_PASSWORDS_KEPT = 5;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** @typedef {{ id: string, origin: string, username: string, password: string, note: string, totpSecret: string, createdAt: number, lastUsedAt: number, updatedAt: number, history?: { password: string, until: number }[] }} VaultEntry */
/** @typedef {{ entries: VaultEntry[], neverSave: string[] }} VaultData */
/** @typedef {{ origin: string, username: string, password: string, expires: number }} PendingSave */

/** @type {Buffer | null} */
let unlockedKey = null;
/** @type {VaultData | null} */
let vault = null;
/** The master password was typed since the last lock (not only the key remembered by the system). */
let masterTyped = false;
let idleMinutes = DEFAULT_IDLE_MIN;
let failedUnlocks = 0;
/** @type {ReturnType<typeof setInterval> | null} */
let idleTimer = null;
/** @type {{ text: string, timer: ReturnType<typeof setTimeout> } | null} */
let copied = null;
/** @type {((locked: boolean) => void) | null} */
let onLockNotify = null;
/** Logins waiting for "Save"; the password stays in this process. @type {Map<string, PendingSave>} */
const pendingSaves = new Map();
/** Sites that already got the "unlock to save" question while the vault was locked. */
const askedWhileLocked = new Set();

function fail(key, code) {
  const err = new Error(tr(key));
  if (code) err.code = code;
  return err;
}

/* ── file ─────────────────────────────────────────────────────────────── */

function paths() {
  const dir = app.getPath('userData');
  return {
    vaultPath: path.join(dir, 'djxxr-passwords.vault'),
    rememberPath: path.join(dir, 'djxxr-passwords.remember'),
  };
}
const backupPath = () => `${paths().vaultPath}.bak`;

const b64 = (buf) => Buffer.from(buf).toString('base64');
const fromB64 = (s) => Buffer.from(String(s || ''), 'base64');

const parseEnvelope = (file) => checkEnvelope(JSON.parse(fs.readFileSync(file, 'utf8')));

function checkEnvelope(env) {
  if (env?.magic !== MAGIC) throw fail('main.pw.badFormat');
  if (env.version !== 1 && env.version !== 2) throw fail('main.pw.badVersion');
  if (!env.iv || !env.tag || !env.ciphertext || !env.kdf?.salt) throw fail('main.pw.badFormat');
  return env;
}

/** The vault, or the copy from before the last change when the file itself is damaged. */
function readFileEnvelope() {
  const { vaultPath } = paths();
  const backup = backupPath();
  if (!fs.existsSync(vaultPath) && !fs.existsSync(backup)) return null;
  try {
    return parseEnvelope(vaultPath);
  } catch (err) {
    if (!fs.existsSync(backup)) throw err;
    console.warn('[passwords] vault file unreadable, using the backup copy');
    return parseEnvelope(backup);
  }
}

function writeSynced(file, data) {
  const fd = fs.openSync(file, 'w', 0o600);
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function writeFileEnvelope(env) {
  const { vaultPath } = paths();
  const tmp = `${vaultPath}.tmp`;
  writeSynced(tmp, JSON.stringify(env));
  try {
    parseEnvelope(vaultPath);
    fs.copyFileSync(vaultPath, backupPath());
  } catch {
    /* first write, or the current file is damaged: keep the older backup */
  }
  fs.renameSync(tmp, vaultPath);
}

/* ── crypto ───────────────────────────────────────────────────────────── */

function deriveKey(password, salt, params = SCRYPT) {
  return scrypt(String(password), salt, params.keyLen, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: 256 * 1024 * 1024,
  });
}

function keyFor(env, master) {
  const kdf = env.kdf;
  return deriveKey(master, fromB64(kdf.salt), {
    N: kdf.N || SCRYPT_V1.N,
    r: kdf.r || SCRYPT_V1.r,
    p: kdf.p || SCRYPT_V1.p,
    keyLen: kdf.keyLen || SCRYPT_V1.keyLen,
  });
}

function encryptBlob(key, plaintextObj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const pt = Buffer.from(JSON.stringify(plaintextObj), 'utf8');
  const enc = Buffer.concat([cipher.update(pt), cipher.final()]);
  pt.fill(0);
  return { iv: b64(iv), tag: b64(cipher.getAuthTag()), ciphertext: b64(enc) };
}

function decryptBlob(key, envelope) {
  const tag = fromB64(envelope.tag);
  if (tag.length !== 16) throw fail('main.pw.badFormat');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, fromB64(envelope.iv));
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(fromB64(envelope.ciphertext)), decipher.final()]);
  const data = JSON.parse(pt.toString('utf8'));
  pt.fill(0);
  return data;
}

const sameKey = (a, b) => Boolean(a && b) && a.length === b.length && crypto.timingSafeEqual(a, b);

function writeVault(key, base, salt) {
  writeFileEnvelope({
    ...base,
    magic: MAGIC,
    version: VERSION,
    ...(salt ? { kdf: { name: 'scrypt', salt: b64(salt), ...SCRYPT } } : {}),
    ...encryptBlob(key, vault),
    entryCount: vault.entries.length,
  });
}

function persistUnlocked() {
  requireUnlocked();
  const env = readFileEnvelope();
  if (!env) throw fail('main.pw.noFile');
  writeVault(unlockedKey, env);
}

/* ── remembered key (Windows account) ─────────────────────────────────── */

/** On Linux without a keyring safeStorage "encrypts" with a fixed key: not worth trusting. */
function canRemember() {
  if (!safeStorage.isEncryptionAvailable()) return false;
  return safeStorage.getSelectedStorageBackend?.() !== 'basic_text' || process.platform !== 'linux';
}

function clearRemember() {
  fs.rmSync(paths().rememberPath, { force: true });
}

function saveRememberKey(key) {
  if (!canRemember()) throw fail('main.pw.noSafeStorage');
  fs.writeFileSync(paths().rememberPath, safeStorage.encryptString(b64(key)), { mode: 0o600 });
}

function loadRememberKey() {
  const { rememberPath } = paths();
  if (!fs.existsSync(rememberPath) || !safeStorage.isEncryptionAvailable()) return null;
  try {
    return fromB64(safeStorage.decryptString(fs.readFileSync(rememberPath)));
  } catch {
    clearRemember();
    return null;
  }
}

/* ── lock / unlock ────────────────────────────────────────────────────── */

function lockVault(reason = 'manual') {
  const wasOpen = Boolean(unlockedKey);
  unlockedKey?.fill(0);
  unlockedKey = null;
  vault = null;
  masterTyped = false;
  pendingSaves.clear();
  strengthLib.stop();
  if (wasOpen) void clearCopied();
  try {
    onLockNotify?.(true);
  } catch {
    /* window already gone */
  }
  return { ok: true, reason };
}

/**
 * Locks when nobody uses the computer. The old timer counted calls from pages as activity, so
 * an open login page kept the vault unlocked, while reading a page for 15 minutes locked it.
 */
function checkIdle() {
  if (!unlockedKey) return;
  if (powerMonitor.getSystemIdleTime() >= idleMinutes * 60) lockVault('idle');
}

function status() {
  let env = null;
  let damaged = false;
  try {
    env = readFileEnvelope();
  } catch {
    damaged = true;
  }
  return {
    setup: Boolean(env) || damaged,
    damaged,
    unlocked: Boolean(unlockedKey && vault),
    masterTyped,
    remember: fs.existsSync(paths().rememberPath),
    rememberAvailable: canRemember(),
    entryCount: vault ? vault.entries.length : (env?.entryCount ?? 0),
    idleMinutes,
    masterMinChars: MASTER_MIN_CHARS,
  };
}

function requireUnlocked() {
  if (!unlockedKey || !vault) throw fail('main.pw.locked', 'LOCKED');
}

/** Showing or copying a password needs the master password typed at least once since the lock. */
function requireMaster() {
  requireUnlocked();
  if (!masterTyped) throw fail('main.pw.confirmMaster', 'REAUTH');
}

async function masterProblem(master) {
  if (typeof master !== 'string' || master.length < MASTER_MIN_CHARS) return tr('main.pw.masterMin');
  const { score } = await strengthLib.strength(master);
  return score < MASTER_MIN_SCORE ? tr('main.pw.masterWeak') : '';
}

function rememberIfAsked(remember, result) {
  if (remember === false) clearRemember();
  if (remember !== true) return result;
  try {
    saveRememberKey(unlockedKey);
  } catch (e) {
    return { ...result, rememberError: String(e.message || e) };
  }
  return { ...result, remember: true };
}

async function setup(masterPassword, remember) {
  const problem = await masterProblem(masterPassword);
  if (problem) return { ok: false, error: problem };
  if (readFileEnvelope()) return { ok: false, error: tr('main.pw.exists') };
  const salt = crypto.randomBytes(16);
  const key = await deriveKey(masterPassword, salt);
  vault = { entries: [], neverSave: [] };
  unlockedKey = key;
  masterTyped = true;
  writeVault(key, { createdAt: Date.now() }, salt);
  return rememberIfAsked(Boolean(remember), { ok: true, ...status() });
}

function openWithKey(env, key) {
  try {
    const data = decryptBlob(key, env);
    vault = { ...data, entries: data.entries || [], neverSave: data.neverSave || [] };
    unlockedKey = key;
    return true;
  } catch {
    return false;
  }
}

async function unlock(masterPassword, remember) {
  const env = readFileEnvelope();
  if (!env) return { ok: false, error: tr('main.pw.createFirst') };
  if (typeof masterPassword !== 'string' || !masterPassword) {
    return { ok: false, error: tr('main.pw.enterMaster') };
  }
  // From the 6th wrong password in a row each try waits longer (up to 30 s).
  if (failedUnlocks >= 5) {
    await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** (failedUnlocks - 5))));
  }
  const key = await keyFor(env, masterPassword);
  if (!openWithKey(env, key)) {
    key.fill(0);
    failedUnlocks++;
    return { ok: false, error: tr('main.pw.wrongOrCorrupt') };
  }
  failedUnlocks = 0;
  masterTyped = true;
  const result = { ok: true, ...status() };
  if (env.version < VERSION || (env.kdf.N || 0) < SCRYPT.N) {
    try {
      await rekey(masterPassword, env);
      result.migrated = true;
    } catch (e) {
      result.migrateError = String(e.message || e);
    }
  }
  return rememberIfAsked(remember, result);
}

/** Encrypts the open vault with a fresh salt and key for `master`. */
async function rekey(master, env) {
  const salt = crypto.randomBytes(16);
  const key = await deriveKey(master, salt);
  requireUnlocked();
  writeVault(key, env, salt);
  unlockedKey.fill(0);
  unlockedKey = key;
  // The backup still opens with the previous master password.
  fs.rmSync(backupPath(), { force: true });
  if (fs.existsSync(paths().rememberPath)) {
    try {
      saveRememberKey(key);
    } catch {
      clearRemember();
    }
  }
}

function tryAutoUnlock() {
  if (unlockedKey) return status();
  const key = loadRememberKey();
  if (!key) return status();
  try {
    const env = readFileEnvelope();
    if (!env || !openWithKey(env, key)) key.fill(0);
  } catch {
    key.fill(0);
  }
  return status();
}

async function isMaster(master) {
  const env = readFileEnvelope();
  if (!env || !master) return false;
  const key = await keyFor(env, master);
  const ok = sameKey(key, unlockedKey);
  key.fill(0);
  return ok;
}

/** "Type the master password to see this" for a vault opened by the remembered key. */
async function confirmMaster(master) {
  requireUnlocked();
  if (!(await isMaster(master))) return { ok: false, error: tr('main.pw.wrongMaster') };
  requireUnlocked();
  masterTyped = true;
  return { ok: true };
}

async function changeMaster(oldPassword, newPassword) {
  requireUnlocked();
  if (!(await isMaster(oldPassword))) return { ok: false, error: tr('main.pw.wrongCurrent') };
  const problem = await masterProblem(newPassword);
  if (problem) return { ok: false, error: problem };
  await rekey(newPassword, readFileEnvelope());
  masterTyped = true;
  return { ok: true };
}

function setRemember(on) {
  if (!on) {
    clearRemember();
    return { ok: true, remember: false };
  }
  requireMaster();
  saveRememberKey(unlockedKey);
  return { ok: true, remember: true };
}

/** Forgotten master password: start over. The old file stays next to the new one, still encrypted. */
function reset() {
  const { vaultPath } = paths();
  lockVault('reset');
  clearRemember();
  const kept = `${vaultPath}.old-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  if (fs.existsSync(vaultPath)) fs.renameSync(vaultPath, kept);
  fs.rmSync(backupPath(), { force: true });
  failedUnlocks = 0;
  return { ok: true, ...status() };
}

/** For a copy of the whole Vio: the vault as it lies on the disk, still encrypted. */
function vaultFile() {
  const env = readFileEnvelope();
  return env ? JSON.stringify(env) : null;
}

function vaultCount(text) {
  try {
    return Number(checkEnvelope(JSON.parse(text)).entryCount) || 0;
  } catch {
    return null;
  }
}

/** The vault of a copy takes the place of this one. It opens with its own master password. */
function replaceVault(text) {
  const env = text ? checkEnvelope(JSON.parse(text)) : null;
  lockVault('restore');
  clearRemember();
  if (env) writeFileEnvelope(env);
  else {
    fs.rmSync(paths().vaultPath, { force: true });
    fs.rmSync(backupPath(), { force: true });
  }
  failedUnlocks = 0;
}

function setIdleMinutes(n) {
  idleMinutes = Math.min(240, Math.max(1, Number(n) || DEFAULT_IDLE_MIN));
  return { idleMinutes };
}

/* ── entries ──────────────────────────────────────────────────────────── */

function publicEntry(e) {
  return {
    id: e.id,
    origin: e.origin,
    username: e.username,
    note: e.note || '',
    hasTotp: Boolean(e.totpSecret),
    createdAt: e.createdAt,
    lastUsedAt: e.lastUsedAt,
    updatedAt: e.updatedAt,
  };
}

function normalizeOrigin(input) {
  try {
    const raw = String(input || '').trim();
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname) return '';
    return u.origin;
  } catch {
    return '';
  }
}

const isHttpsOrigin = (origin) => /^https:\/\//i.test(origin);

/**
 * May this entry be offered on this page? "exact": same address. "site": another subdomain of
 * the same site by the Public Suffix List (konto.sklep.pl ↔ www.sklep.pl, but never two
 * different users of github.io). Always https; an entry saved for http also fits the https page.
 */
function matchLevel(entryOrigin, pageUrl) {
  const page = normalizeOrigin(pageUrl);
  if (!page || !isHttpsOrigin(page)) return '';
  if (entryOrigin.replace(/^http:/, 'https:') === page) return 'exact';
  const a = new URL(entryOrigin);
  const b = new URL(page);
  if (a.port || b.port || !b.hostname.includes('.')) return '';
  const site = siteOf(b.hostname);
  const isAddress = /^[\d.]+$|:/.test(b.hostname);
  return !isAddress && site && siteOf(a.hostname) === site ? 'site' : '';
}

const byLastUse = (a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0);

function entryById(id) {
  requireUnlocked();
  const e = vault.entries.find((x) => x.id === id);
  if (!e) throw fail('main.pw.entryNotFound');
  return e;
}

function listEntries(query) {
  requireUnlocked();
  const q = String(query || '')
    .trim()
    .toLowerCase();
  return vault.entries
    .filter((e) => !q || [e.origin, e.username, e.note].some((s) => (s || '').toLowerCase().includes(q)))
    .map(publicEntry)
    .sort(byLastUse);
}

/** Accounts for a page: the exact address first, then the rest of the site. */
function findForOrigin(pageUrl) {
  requireUnlocked();
  return vault.entries
    .map((e) => ({ ...publicEntry(e), match: matchLevel(e.origin, pageUrl) }))
    .filter((e) => e.match)
    .sort((a, b) => Number(b.match === 'exact') - Number(a.match === 'exact') || byLastUse(a, b));
}

function getEntry(id) {
  requireMaster();
  const e = entryById(id);
  return {
    ...publicEntry(e),
    password: e.password,
    totpSecret: e.totpSecret || '',
    history: (e.history || []).map((h) => ({ ...h })),
  };
}

/**
 * Values for one page. The page address comes from the browser, never from the page itself.
 * @param {{ field?: 'login' | 'otp', trace?: boolean }} [opts] trace: false = leave no "last used"
 */
function getPasswordForAutofill(id, pageUrl, opts = {}) {
  const e = entryById(id);
  if (!isHttpsOrigin(normalizeOrigin(pageUrl))) throw fail('main.pw.autofillHttps');
  if (!matchLevel(e.origin, pageUrl)) throw fail('main.pw.originMismatch');
  if (opts.trace !== false) {
    e.lastUsedAt = Date.now();
    persistUnlocked();
  }
  if (opts.field === 'otp') return { code: getTotp(id).code };
  return { username: e.username, password: e.password };
}

function checkedTotp(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const secret = totp.normalize(raw);
  if (!secret) throw fail('main.pw.badTotp');
  return secret;
}

function sameAccount(origin, username, exceptId) {
  return vault.entries.find(
    (e) => e.origin === origin && e.username === username && e.id !== exceptId,
  );
}

function newEntry(fields) {
  const now = Date.now();
  const entry = {
    id: crypto.randomUUID(),
    note: '',
    totpSecret: '',
    createdAt: now,
    lastUsedAt: now,
    updatedAt: now,
    ...fields,
  };
  vault.entries.push(entry);
  return entry;
}

/** The replaced password is kept: a site may refuse the new one after we already saved it. */
function setPassword(entry, password) {
  if (entry.password === password) return;
  if (entry.password) {
    entry.history = [
      { password: entry.password, until: Date.now() },
      ...(entry.history || []),
    ].slice(0, OLD_PASSWORDS_KEPT);
  }
  entry.password = password;
  entry.updatedAt = Date.now();
}

function addEntry(input) {
  requireUnlocked();
  const origin = normalizeOrigin(input.origin || input.url);
  if (!origin) throw fail('main.pw.badOrigin');
  const username = String(input.username || '').trim();
  const password = String(input.password || '');
  if (!username && !password) throw fail('main.pw.emptyEntry');
  if (sameAccount(origin, username)) throw fail('main.pw.duplicate', 'DUPLICATE');
  const totpSecret = checkedTotp(input.totpSecret);
  const entry = newEntry({ origin, username, password, note: String(input.note || ''), totpSecret });
  persistUnlocked();
  return publicEntry(entry);
}

function updateEntry(id, patch) {
  const e = entryById(id);
  const origin =
    patch.origin != null || patch.url != null ? normalizeOrigin(patch.origin || patch.url) : e.origin;
  if (!origin) throw fail('main.pw.badOrigin');
  const username = patch.username != null ? String(patch.username).trim() : e.username;
  if (sameAccount(origin, username, id)) throw fail('main.pw.duplicate', 'DUPLICATE');
  const totpSecret = patch.totpSecret != null ? checkedTotp(patch.totpSecret) : e.totpSecret;
  Object.assign(e, { origin, username, totpSecret });
  if (patch.note != null) e.note = String(patch.note);
  if (patch.password != null) setPassword(e, String(patch.password));
  persistUnlocked();
  return publicEntry(e);
}

function removeEntry(id) {
  const e = entryById(id);
  vault.entries = vault.entries.filter((x) => x !== e);
  persistUnlocked();
  return { ok: true };
}

/* ── "save this password?" ────────────────────────────────────────────── */

function neverSaveAdd(originInput) {
  requireUnlocked();
  const origin = normalizeOrigin(originInput);
  if (!origin) throw fail('main.pw.badOrigin');
  if (!vault.neverSave.includes(origin)) vault.neverSave.push(origin);
  persistUnlocked();
  return { ok: true, neverSave: [...vault.neverSave] };
}

function neverSaveList() {
  requireUnlocked();
  return [...vault.neverSave];
}

function neverSaveRemove(originInput) {
  requireUnlocked();
  const origin = normalizeOrigin(originInput);
  vault.neverSave = vault.neverSave.filter((o) => o !== origin);
  persistUnlocked();
  return { ok: true };
}

/**
 * Entry that a login with these values should update; without a user name only a sole account
 * fits. An entry saved without a user name (generated password) gets it from the login.
 */
function entryToUpdate({ origin, username, password }) {
  const here = vault.entries.filter((e) => e.origin.replace(/^http:/, 'https:') === origin);
  if (!username) return here.length === 1 ? here[0] : undefined;
  return (
    here.find((e) => e.username.toLowerCase() === username.toLowerCase()) ||
    here.find((e) => !e.username && e.password === password)
  );
}

/** @returns {{ offer: false, reason: string } | { offer: true, mode: 'create' | 'update', entry?: VaultEntry }} */
function saveDecision({ origin, username, password }) {
  if (vault.neverSave.includes(origin)) return { offer: false, reason: 'never' };
  const known = vault.entries.some(
    (e) =>
      e.password === password &&
      matchLevel(e.origin, origin) &&
      (!username || e.username.toLowerCase() === username.toLowerCase()),
  );
  if (known) return { offer: false, reason: 'unchanged' };
  const entry = entryToUpdate({ origin, username, password });
  return { offer: true, mode: entry ? 'update' : 'create', entry };
}

function dropExpiredSaves() {
  for (const [token, p] of pendingSaves) if (p.expires < Date.now()) pendingSaves.delete(token);
}

function shouldOfferSave(pageUrl, username, password) {
  const origin = normalizeOrigin(pageUrl);
  if (!origin || !isHttpsOrigin(origin)) return { offer: false, reason: 'insecure' };
  const login = { origin, username: String(username || '').trim(), password: String(password || '') };
  if (!login.password) return { offer: false, reason: 'empty' };
  let mode = 'create';
  const locked = !vault;
  if (locked) {
    // Which accounts exist is encrypted, so ask at most once per site and run.
    if (!status().setup) return { offer: false, reason: 'no-vault' };
    if (askedWhileLocked.has(origin)) return { offer: false, reason: 'asked' };
    askedWhileLocked.add(origin);
  } else {
    const d = saveDecision(login);
    if (!d.offer) return d;
    mode = d.mode;
    if (d.entry?.username) login.username = d.entry.username;
  }
  dropExpiredSaves();
  const token = crypto.randomUUID();
  pendingSaves.set(token, { ...login, expires: Date.now() + PENDING_SAVE_MS });
  return { offer: true, mode, locked, token, origin, username: login.username };
}

/** @param {{ username?: string }} [edits] user name corrected in the bar */
function confirmPendingSave(token, edits = {}) {
  requireUnlocked();
  dropExpiredSaves();
  const p = pendingSaves.get(token);
  if (!p) throw fail('main.pw.noPending');
  pendingSaves.delete(token);
  if (edits.username != null) p.username = String(edits.username).trim();
  const entry = entryToUpdate(p);
  if (!entry) return addEntry(p);
  if (!entry.username) entry.username = p.username;
  setPassword(entry, p.password);
  entry.lastUsedAt = Date.now();
  persistUnlocked();
  return publicEntry(entry);
}

function dismissPendingSave(token) {
  pendingSaves.delete(token);
  return { ok: true };
}

/* ── generator, strength, one-time codes ──────────────────────────────── */

const label = (score) => tr(`main.pw.strength${score}`);

async function passwordStrength(pw, userInputs) {
  const res = await strengthLib.strength(pw, Array.isArray(userInputs) ? userInputs : []);
  return { ...res, label: label(res.score) };
}

function generatePassword(opts = {}) {
  const res = generator.generate(opts);
  return { ...res, label: label(res.score) };
}

function getTotp(id) {
  const e = entryById(id);
  const res = totp.code(e.totpSecret);
  if (!res) throw fail('main.pw.noTotp');
  return res;
}

/* ── clipboard ────────────────────────────────────────────────────────── */

/** Formats that tell Windows (clipboard history, cloud sync) and KDE not to keep the text. */
function privateFormats() {
  const raw = (name) => `electron application/osclipboard;format="${name}"`;
  const zero = () => new Blob([new Uint8Array(4)]);
  if (process.platform === 'win32') {
    return {
      [raw('ExcludeClipboardContentFromMonitorProcessing')]: zero(),
      [raw('CanIncludeInClipboardHistory')]: zero(),
      [raw('CanUploadToCloudClipboard')]: zero(),
    };
  }
  if (process.platform === 'linux') {
    return { [raw('x-kde-passwordManagerHint')]: new Blob(['secret']) };
  }
  return {};
}

async function clearCopied() {
  if (!copied) return;
  const { text, timer } = copied;
  copied = null;
  clearTimeout(timer);
  try {
    if ((await clipboard.readText()) === text) clipboard.clear();
  } catch {
    /* */
  }
}

/** Copies a secret and takes it back after 30 s, on lock and on exit. */
async function copySecret(value) {
  const text = String(value || '');
  if (!text) return { ok: false };
  if (copied) clearTimeout(copied.timer);
  let excluded = false;
  try {
    const item = new electron.ClipboardItem({ 'text/plain': text, ...privateFormats() });
    await clipboard.write([item]);
    excluded = true;
  } catch {
    await clipboard.writeText(text);
  }
  const timer = setTimeout(() => void clearCopied(), CLIPBOARD_CLEAR_MS);
  copied = { text, timer };
  return { ok: true, clearMs: CLIPBOARD_CLEAR_MS, excluded };
}

async function copyPassword(id) {
  requireMaster();
  return copySecret(entryById(id).password);
}

/* ── audit ────────────────────────────────────────────────────────────── */

const siteHost = (e) => new URL(e.origin).hostname;

async function audit() {
  requireUnlocked();
  const entries = vault.entries.filter((e) => e.password);
  const weak = [];
  for (const e of entries) {
    const st = await passwordStrength(e.password, [siteOf(siteHost(e)), e.username]);
    if (st.score <= 2) weak.push({ ...publicEntry(e), strength: st.label });
  }
  requireUnlocked();
  /** @type {Map<string, VaultEntry[]>} */
  const byPassword = new Map();
  for (const e of entries) byPassword.set(e.password, [...(byPassword.get(e.password) || []), e]);
  // The same account saved for two subdomains is not a reused password.
  const reused = [...byPassword.values()]
    .filter((group) => new Set(group.map((e) => siteOf(siteHost(e)))).size > 1)
    .flatMap((group) => group.map(publicEntry));
  const old = entries
    .filter((e) => (e.updatedAt || e.createdAt) < Date.now() - YEAR_MS)
    .map(publicEntry);
  return { total: vault.entries.length, weak, reused, old };
}

/** Only on the user's click: asks Have I Been Pwned about 5-character hash prefixes. */
async function checkLeaks(fetchFn = (url, init) => electron.net.fetch(url, init)) {
  requireUnlocked();
  let leaked;
  try {
    leaked = await findLeaked(
      vault.entries.map((e) => e.password),
      fetchFn,
    );
  } catch (err) {
    console.warn('[passwords] leak check', err && err.message);
    return { ok: false, error: tr('main.pw.leakCheckFailed') };
  }
  requireUnlocked();
  const hits = vault.entries
    .filter((e) => leaked.has(e.password))
    .map((e) => ({ ...publicEntry(e), count: leaked.get(e.password) }));
  return { ok: true, leaked: hits };
}

/* ── import / export ──────────────────────────────────────────────────── */

async function exportCsv(masterPassword) {
  requireUnlocked();
  if (!(await isMaster(masterPassword))) throw fail('main.pw.wrongMaster');
  requireUnlocked();
  return { ok: true, csv: csv.toCsv(vault.entries) };
}

function importCsv(csvText) {
  requireUnlocked();
  const rows = csv.parsePasswords(csvText);
  if (!rows) return { ok: false, error: tr('main.pw.csvColumns') };
  if (!rows.length) return { ok: false, error: tr('main.pw.emptyCsv') };
  const result = { ok: true, added: 0, updated: 0, unchanged: 0, skipped: 0 };
  for (const row of rows) {
    // Bitwarden puts several addresses into one cell. Apps (android://…) are not websites.
    const origin = normalizeOrigin(row.url.split(/[,\s]/)[0]);
    if (!origin || !row.password) {
      result.skipped++;
      continue;
    }
    const username = row.username.trim();
    const secret = totp.normalize(row.totp) || '';
    const existing = sameAccount(origin, username);
    if (!existing) {
      newEntry({ origin, username, password: row.password, note: row.note, totpSecret: secret });
      result.added++;
      continue;
    }
    const before = JSON.stringify(existing);
    setPassword(existing, row.password);
    if (row.note && !existing.note) existing.note = row.note;
    if (secret && !existing.totpSecret) existing.totpSecret = secret;
    result[JSON.stringify(existing) === before ? 'unchanged' : 'updated']++;
  }
  persistUnlocked();
  return result;
}

/* ── start ────────────────────────────────────────────────────────────── */

function init(opts = {}) {
  if (typeof opts.idleMinutes === 'number') setIdleMinutes(opts.idleMinutes);
  if (typeof opts.onLock === 'function') onLockNotify = opts.onLock;
  powerMonitor.on('suspend', () => unlockedKey && lockVault('suspend'));
  powerMonitor.on('lock-screen', () => unlockedKey && lockVault('screen-lock'));
  app.on('before-quit', () => void clearCopied());
  if (!idleTimer) {
    idleTimer = setInterval(checkIdle, 15_000);
    idleTimer.unref?.();
  }
  return tryAutoUnlock();
}

module.exports = {
  init,
  status,
  setup,
  unlock,
  lock: lockVault,
  tryAutoUnlock,
  confirmMaster,
  changeMaster,
  setRemember,
  reset,
  setIdleMinutes,
  checkIdle,
  list: listEntries,
  findForOrigin,
  get: getEntry,
  getPasswordForAutofill,
  add: addEntry,
  update: updateEntry,
  remove: removeEntry,
  neverSaveAdd,
  neverSaveList,
  neverSaveRemove,
  shouldOfferSave,
  confirmPendingSave,
  dismissPendingSave,
  generate: generatePassword,
  strength: passwordStrength,
  getTotp,
  copySecret,
  copyPassword,
  audit,
  checkLeaks,
  exportCsv,
  importCsv,
  masterProblem,
  vaultFile,
  vaultCount,
  replaceVault,
  normalizeOrigin,
  matchLevel,
};
