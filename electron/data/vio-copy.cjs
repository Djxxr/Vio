'use strict';

/**
 * A copy of the whole Vio in one encrypted file.
 *
 *   VIOCOPY\n
 *   {"v":1,"kdf":{"name":"scrypt","salt":"…","N":131072,"r":8,"p":1},"iv":"…"}\n
 *   AES-256-GCM(gzip(JSON of the parts)), the last 16 bytes are its tag
 *
 * The first two lines are signed as well. The password vault goes in as it lies on the disk: locked with
 * the master password. Cookies and sign-ins are never part of it.
 */
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const MAGIC = 'VIOCOPY\n';
const VERSION = 1;
const SCRYPT = { N: 131072, r: 8, p: 1 };
const MAX_FILE = 100 * 1024 * 1024;
const MAX_UNPACKED = 400 * 1024 * 1024;
const MAX = {
  bookmarks: 100_000,
  folders: 10_000,
  notes: 20_000,
  history: 500_000,
  extensions: 200,
};

const scrypt = promisify(crypto.scrypt);
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const keyOf = (password, salt) =>
  scrypt(String(password).normalize('NFC'), salt, 32, { ...SCRYPT, maxmem: 256 * 1024 * 1024 });

const bad = (code) => Object.assign(new Error(code), { code });

async function seal(parts, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kdf = { name: 'scrypt', salt: salt.toString('base64'), ...SCRYPT };
  const head = Buffer.from(
    `${MAGIC}${JSON.stringify({ v: VERSION, kdf, iv: iv.toString('base64') })}\n`,
  );
  const cipher = crypto.createCipheriv('aes-256-gcm', await keyOf(password, salt), iv);
  cipher.setAAD(head);
  const body = await gzip(JSON.stringify(parts));
  return Buffer.concat([head, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
}

async function open(file, password) {
  if (file.length > MAX_FILE) throw bad('format');
  if (file.subarray(0, MAGIC.length).toString('latin1') !== MAGIC) throw bad('format');
  const end = file.indexOf(10, MAGIC.length);
  if (end < 0 || end > 1000 || file.length < end + 18) throw bad('format');
  let info;
  try {
    info = JSON.parse(file.subarray(MAGIC.length, end).toString('utf8'));
  } catch {
    throw bad('format');
  }
  if (Number(info?.v) > VERSION) throw bad('newer');
  const { kdf } = info || {};
  // Only the strength that Vio writes: another one could be weak, or eat the whole memory.
  if (info?.v !== VERSION || kdf?.name !== 'scrypt') throw bad('format');
  if (Object.entries(SCRYPT).some(([name, value]) => kdf[name] !== value)) throw bad('format');
  const salt = Buffer.from(String(kdf.salt), 'base64');
  const iv = Buffer.from(String(info.iv), 'base64');
  if (salt.length !== 16 || iv.length !== 12) throw bad('format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', await keyOf(password, salt), iv);
  decipher.setAAD(file.subarray(0, end + 1));
  decipher.setAuthTag(file.subarray(file.length - 16));
  let body;
  try {
    body = Buffer.concat([
      decipher.update(file.subarray(end + 1, file.length - 16)),
      decipher.final(),
    ]);
  } catch {
    throw bad('password');
  }
  let parts;
  try {
    parts = JSON.parse((await gunzip(body, { maxOutputLength: MAX_UNPACKED })).toString('utf8'));
  } catch {
    throw bad('format');
  }
  if (!parts || typeof parts !== 'object') throw bad('format');
  return clean(parts);
}

const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const time = (value) => (Number.isFinite(value) && value > 0 ? value : Date.now());
const plain = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 100;

/** The password proves who made the file, not that its content is right. */
function clean(raw) {
  const folders = list(raw.folders, MAX.folders)
    .filter((f) => plain(f) && isId(f.id))
    .map((f) => ({
      id: f.id,
      title: text(f.title, 500),
      ...(isId(f.parentId) ? { parentId: f.parentId } : {}),
      ...(Number.isFinite(f.at) ? { at: f.at } : {}),
    }));
  return {
    createdAt: time(raw.createdAt),
    version: text(raw.version, 20),
    settings: plain(raw.settings),
    folders,
    bookmarks: list(raw.bookmarks, MAX.bookmarks)
      .filter(
        (b) => plain(b) && isId(b.id) && /^(https?|file|about|view-source):/i.test(text(b.url, 20)),
      )
      .map((b) => ({
        id: b.id,
        title: text(b.title, 1000),
        url: text(b.url, 8192),
        createdAt: time(b.createdAt),
        ...(isId(b.folderId) ? { folderId: b.folderId } : {}),
        ...(b.iconOnly === true ? { iconOnly: true } : {}),
      })),
    notes: list(raw.notes, MAX.notes)
      .filter((n) => plain(n) && isId(n.id))
      .map((n) => ({
        id: n.id,
        title: text(n.title, 500),
        body: text(n.body, 1_000_000),
        createdAt: time(n.createdAt),
        updatedAt: time(n.updatedAt),
      })),
    history: list(raw.history, MAX.history)
      .filter((v) => plain(v) && typeof v.url === 'string' && Number.isFinite(v.lastVisit))
      .map((v) => ({
        url: v.url.slice(0, 8192),
        title: text(v.title, 500),
        lastVisit: v.lastVisit,
        visitCount: Math.max(1, Number(v.visitCount) || 1),
        typedCount: Math.max(0, Number(v.typedCount) || 0),
      })),
    extensions: list(raw.extensions, MAX.extensions)
      .filter((x) => plain(x) && /^[a-p]{32}$/.test(x.id))
      .map((x) => ({ id: x.id, name: text(x.name, 200) || x.id })),
    vault: typeof raw.vault === 'string' && raw.vault.length < 50_000_000 ? raw.vault : null,
  };
}

module.exports = { seal, open, clean, MAX_FILE };
