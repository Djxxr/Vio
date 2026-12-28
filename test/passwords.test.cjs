'use strict';

/** Vault, generator, strength, one-time codes, CSV and leak check (Electron is mocked). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-pw-'));
const vaultFile = path.join(dir, 'djxxr-passwords.vault');
let idleSeconds = 0;
let clip = '';
const locks = [];
const electronMock = {
  app: { getPath: () => dir, on: () => {} },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (s) => Buffer.from(`WRAP:${s}`),
    decryptString: (b) => String(b).slice(5),
  },
  powerMonitor: { on: () => {}, getSystemIdleTime: () => idleSeconds },
  clipboard: {
    writeText: async (t) => void (clip = t),
    readText: async () => clip,
    clear: () => void (clip = ''),
  },
};
const load = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? electronMock : load(request, ...rest));

const pw = require('../electron/passwords.cjs');
const generator = require('../electron/lib/password-generator.cjs');
const totp = require('../electron/lib/totp.cjs');
const csv = require('../electron/lib/password-csv.cjs');
const breaches = require('../electron/lib/password-breaches.cjs');

const MASTER = 'Zielony-Rower-88!';
const NEW_MASTER = 'Czerwony.Tramwaj.41';
const code = (c) => (e) => e.code === c;

async function vaultBasics() {
  pw.init({ onLock: () => locks.push(1) });
  assert.equal(pw.status().setup, false);
  assert.equal((await pw.setup('krotkie', false)).ok, false, 'too short');
  assert.equal((await pw.setup('Password123!', false)).ok, false, 'long enough, but on every list');
  assert.equal((await pw.setup(MASTER, false)).ok, true);

  const a = pw.add({ url: 'example.com/login', username: 'ala', password: 'Tajne!haslo-1', note: 'n' });
  assert.equal(a.origin, 'https://example.com', 'https added, path dropped');
  assert.ok(!('password' in a) && !('password' in pw.list()[0]), 'lists never carry passwords');
  assert.throws(() => pw.add({ url: 'https://example.com', username: 'ala', password: 'x' }), code('DUPLICATE'));
  assert.throws(() => pw.add({ url: 'javascript:alert(1)', username: 'x', password: 'x' }));

  pw.update(a.id, { password: 'Tajne!haslo-2' });
  const full = pw.get(a.id);
  assert.equal(full.password, 'Tajne!haslo-2');
  assert.deepEqual(full.history.map((h) => h.password), ['Tajne!haslo-1'], 'old password is kept');

  const raw = fs.readFileSync(vaultFile, 'utf8');
  assert.ok(!/Tajne|example\.com|ala/.test(raw), 'nothing readable in the file');
  assert.equal(JSON.parse(raw).kdf.N, 131072);
  assert.equal(JSON.parse(raw).entryCount, 1);

  pw.lock();
  assert.throws(() => pw.list(), code('LOCKED'));
  assert.equal((await pw.unlock('zle-haslo', false)).ok, false);
  assert.equal((await pw.unlock(MASTER, false)).ok, true);
}

async function rememberedKey() {
  assert.equal(pw.setRemember(true).ok, true);
  pw.lock();
  assert.equal(pw.tryAutoUnlock().unlocked, true, 'opens without the master password');
  const { id } = pw.list()[0];
  assert.throws(() => pw.get(id), code('REAUTH'), 'but does not show passwords');
  await assert.rejects(pw.copyPassword(id), code('REAUTH'));
  assert.equal(pw.getPasswordForAutofill(id, 'https://example.com/').password, 'Tajne!haslo-2');
  assert.equal((await pw.confirmMaster('zle')).ok, false);
  assert.equal((await pw.confirmMaster(MASTER)).ok, true);
  assert.equal(pw.get(id).password, 'Tajne!haslo-2');
  pw.setRemember(false);
  pw.lock();
  assert.equal(pw.tryAutoUnlock().unlocked, false);
  await pw.unlock(MASTER);
}

async function damagedFile() {
  const good = fs.readFileSync(vaultFile);
  const { id } = pw.list()[0];
  pw.update(id, { note: 'nowa' });
  fs.writeFileSync(vaultFile, 'power cut');
  pw.lock();
  assert.equal((await pw.unlock(MASTER)).ok, true, 'opens the copy from before the last change');
  assert.equal(pw.list()[0].note, 'n');
  pw.update(id, { note: 'n' });
  assert.equal(JSON.parse(fs.readFileSync(vaultFile, 'utf8')).magic, 'DXPW', 'file repaired');
  fs.writeFileSync(vaultFile, good);
}

function sites() {
  const m = pw.matchLevel;
  assert.equal(m('https://mojbank.pl', 'https://mojbank.pl/koszyk'), 'exact');
  assert.equal(m('http://mojbank.pl', 'https://mojbank.pl/'), 'exact', 'saved for http, page is https now');
  assert.equal(m('https://konto.mojbank.pl', 'https://www.mojbank.pl/'), 'site');
  assert.equal(m('https://mojbank.pl', 'http://mojbank.pl/'), '', 'never on http');
  assert.equal(m('https://mojbank.pl', 'https://mojbank.pl.zly.com/'), '');
  assert.equal(m('https://sklep.com.pl', 'https://inny.com.pl/'), '');
  assert.equal(m('https://ala.github.io', 'https://zly.github.io/'), '', 'users of github.io are strangers');
  assert.equal(m('https://192.168.0.1', 'https://192.168.0.2/'), '');
  assert.equal(m('https://mojbank.pl', 'https://mojbank.pl:8443/'), '');

  const b = pw.add({ url: 'https://konto.mojbank.pl', username: 'ala', password: 'Sklepowe#77' });
  const c = pw.add({ url: 'https://www.mojbank.pl', username: 'firma', password: 'Sklepowe#78' });
  assert.deepEqual(pw.findForOrigin('https://www.mojbank.pl/').map((e) => [e.username, e.match]), [
    ['firma', 'exact'],
    ['ala', 'site'],
  ]);
  assert.throws(() => pw.getPasswordForAutofill(b.id, 'https://zly.pl/'));
  assert.throws(() => pw.getPasswordForAutofill(b.id, 'http://konto.mojbank.pl/'));
  const used = pw.list().find((e) => e.id === c.id).lastUsedAt;
  pw.getPasswordForAutofill(c.id, 'https://www.mojbank.pl/', { trace: false });
  assert.equal(pw.list().find((e) => e.id === c.id).lastUsedAt, used, 'private tab leaves no trace');
}

async function saving() {
  const url = 'https://nowa.pl/login';
  const offer = pw.shouldOfferSave(url, 'jan', 'Kaktus%55');
  assert.equal(offer.mode, 'create');
  assert.ok(!('password' in offer));
  const other = pw.shouldOfferSave('https://druga.pl', 'ewa', 'Paproc%55');
  const saved = pw.confirmPendingSave(offer.token, { username: 'jan2' });
  assert.equal(saved.username, 'jan2', 'user name corrected in the bar');
  assert.throws(() => pw.confirmPendingSave(offer.token), 'a token works once');
  assert.equal(pw.confirmPendingSave(other.token).origin, 'https://druga.pl', 'two tabs do not mix');
  assert.equal(pw.shouldOfferSave(url, 'JAN2', 'Kaktus%55').reason, 'unchanged');
  assert.equal(pw.shouldOfferSave('https://www.nowa.pl', 'jan2', 'Kaktus%55').reason, 'unchanged');
  assert.equal(pw.shouldOfferSave('https://www.nowa.pl', 'jan2', 'Inne%555').mode, 'create', 'another subdomain is not overwritten');
  const upd = pw.shouldOfferSave(url, '', 'Kaktus%56');
  assert.deepEqual([upd.mode, upd.username], ['update', 'jan2'], 'change form without a user name');
  pw.confirmPendingSave(upd.token);
  assert.equal(pw.get(saved.id).password, 'Kaktus%56');

  const gen = pw.shouldOfferSave('https://gen.pl', '', 'Wygenerowane%1');
  const g = pw.confirmPendingSave(gen.token);
  const later = pw.shouldOfferSave('https://gen.pl', 'nowy', 'Wygenerowane%1');
  assert.equal(pw.confirmPendingSave(later.token).id, g.id, 'user name joins the generated password');
  assert.equal(pw.list().find((e) => e.id === g.id).username, 'nowy');

  pw.neverSaveAdd('https://nigdy.pl');
  assert.equal(pw.shouldOfferSave('https://nigdy.pl/x', 'a', 'b').reason, 'never');
  assert.equal(pw.shouldOfferSave('http://nowa.pl', 'a', 'b').reason, 'insecure');

  const pending = pw.shouldOfferSave('https://trzecia.pl', 'a', 'Bez%Zapisu1');
  pw.lock();
  await pw.unlock(MASTER);
  assert.throws(() => pw.confirmPendingSave(pending.token), 'lock forgets waiting passwords');
  pw.lock();
  const locked = pw.shouldOfferSave('https://trzecia.pl', 'a', 'Zapisz%Mnie1');
  assert.deepEqual([locked.offer, locked.locked], [true, true]);
  assert.equal(pw.shouldOfferSave('https://trzecia.pl', 'a', 'x').reason, 'asked', 'asks once while locked');
  await pw.unlock(MASTER);
  assert.equal(pw.confirmPendingSave(locked.token).origin, 'https://trzecia.pl', 'unlock and save');
}

async function idleAndClipboard() {
  pw.setIdleMinutes(5);
  idleSeconds = 299;
  pw.checkIdle();
  assert.equal(pw.status().unlocked, true);
  const { id } = pw.list().find((e) => e.origin === 'https://example.com');
  await pw.copyPassword(id);
  assert.equal(clip, 'Tajne!haslo-2');
  idleSeconds = 300;
  locks.length = 0;
  pw.checkIdle();
  await new Promise((r) => setImmediate(r));
  assert.equal(pw.status().unlocked, false);
  assert.equal(locks.length, 1);
  assert.equal(clip, '', 'locking takes the copied password back');
  idleSeconds = 0;
  await pw.unlock(MASTER);
  await pw.copyPassword(id);
  clip = 'something else';
  pw.lock();
  await new Promise((r) => setImmediate(r));
  assert.equal(clip, 'something else', 'never clears what the user copied later');
  await pw.unlock(MASTER);
}

async function masterChange() {
  assert.equal((await pw.changeMaster('zle', NEW_MASTER)).ok, false);
  assert.equal((await pw.changeMaster(MASTER, 'qwerty123456')).ok, false);
  assert.equal((await pw.changeMaster(MASTER, NEW_MASTER)).ok, true);
  assert.ok(!fs.existsSync(`${vaultFile}.bak`), 'no copy that the old password still opens');
  pw.lock();
  assert.equal((await pw.unlock(MASTER)).ok, false);
  assert.equal((await pw.unlock(NEW_MASTER)).ok, true);
}

async function auditAndLeaks() {
  pw.add({ url: 'https://a1.pl', username: 'u', password: 'kochanie1' });
  pw.add({ url: 'https://b1.pl', username: 'u', password: 'kochanie1' });
  pw.add({ url: 'https://m.b1.pl', username: 'u2', password: 'Inne-Mocne-Haslo-731' });
  pw.add({ url: 'https://www.b1.pl', username: 'u2', password: 'Inne-Mocne-Haslo-731' });
  const a = await pw.audit();
  const hosts = (xs) => xs.map((e) => e.origin).sort();
  assert.deepEqual(hosts(a.reused), ['https://a1.pl', 'https://b1.pl'], 'two subdomains of one site are fine');
  assert.ok(hosts(a.weak).includes('https://a1.pl'), 'a popular Polish word is weak');

  const urls = [];
  const res = await pw.checkLeaks(async (url, init) => {
    urls.push(url);
    assert.equal(init.credentials, 'omit');
    const hash = breaches.sha1('kochanie1');
    const body = url.endsWith(hash.slice(0, 5)) ? `${'0'.repeat(35)}:0\r\n${hash.slice(5)}:4321` : '';
    return { ok: true, text: async () => body };
  });
  assert.deepEqual(res.leaked.map((e) => [e.origin, e.count]).sort(), [['https://a1.pl', 4321], ['https://b1.pl', 4321]]);
  assert.ok(urls.every((u) => /\/range\/[0-9A-F]{5}$/.test(u)), 'only 5 characters of the hash leave');
  assert.equal(new Set(urls).size, urls.length);
  const down = await pw.checkLeaks(async () => ({ ok: false, status: 503 }));
  assert.equal(down.ok, false, 'an outage is not "no leaks"');
}

async function csvFiles() {
  await assert.rejects(pw.exportCsv('zle'));
  const { csv: out } = await pw.exportCsv(NEW_MASTER);
  assert.deepEqual(csv.parsePasswords(out).find((r) => r.username === 'ala' && r.url === 'https://example.com'), {
    url: 'https://example.com', username: 'ala', password: 'Tajne!haslo-2', note: 'n', totp: '',
  });
  const bitwarden =
    '\uFEFFfolder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\r\n' +
    ',,login,X,"line 1\nline ""2""",,0,"https://bw.pl/login,https://app.bw.pl",bw,"prze,cinek",JBSWY3DPEHPK3PXP\r\n' +
    ',,note,Y,only a note,,0,,,,\r\n';
  assert.deepEqual(pw.importCsv(bitwarden), { ok: true, added: 1, updated: 0, unchanged: 0, skipped: 1 });
  const e = pw.get(pw.list('bw.pl')[0].id);
  assert.deepEqual([e.password, e.note, e.totpSecret], ['prze,cinek', 'line 1\nline "2"', 'JBSWY3DPEHPK3PXP']);
  assert.equal(pw.importCsv(bitwarden).unchanged, 1, 'second import changes nothing');
  assert.equal(pw.importCsv('Title;Url;Username;Password\nA;https://sr.pl;x;y').added, 1, 'semicolons');
  assert.equal(pw.importCsv('url,username,password\nandroid://k@com.app/,a,b\nhttps://bw.pl,bw,nowe').updated, 1);
  assert.equal(pw.get(e.id).history[0].password, 'prze,cinek', 'import keeps the replaced password');
  assert.equal(pw.importCsv('a,b\n1,2').ok, false);
}

function oneTimeCodes() {
  // RFC 6238, appendix B
  const key = (s) => {
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = [...Buffer.from(s)].map((b) => b.toString(2).padStart(8, '0')).join('');
    return bits.match(/.{1,5}/g).map((b) => abc[parseInt(b.padEnd(5, '0'), 2)]).join('');
  };
  const link = (seed, alg) => `otpauth://totp/x?secret=${key(seed)}&digits=8&algorithm=${alg}`;
  const seed = '1234567890'.repeat(7);
  assert.equal(totp.code(link(seed.slice(0, 20), 'SHA1'), 59_000).code, '94287082');
  assert.equal(totp.code(link(seed.slice(0, 32), 'SHA256'), 1111111109_000).code, '68084774');
  assert.equal(totp.code(link(seed.slice(0, 64), 'SHA512'), 20000000000_000).code, '47863826');
  assert.equal(totp.normalize('jbsw y3dp ehpk 3pxp'), 'JBSWY3DPEHPK3PXP');
  assert.equal(totp.normalize('otpauth://totp/A:b?secret=JBSWY3DPEHPK3PXP&issuer=A'), 'JBSWY3DPEHPK3PXP');
  assert.equal(totp.normalize('not a key!'), null);
  assert.equal(totp.normalize('otpauth://hotp/A?secret=JBSWY3DPEHPK3PXP'), null);
  assert.throws(() => pw.add({ url: 'https://t.pl', username: 'a', password: 'b', totpSecret: '0189' }));
}

async function generatorAndStrength() {
  for (let i = 0; i < 300; i++) {
    const { password } = generator.generate({ length: 8 });
    assert.equal(password.length, 8);
    assert.match(password, /[a-z]/);
    assert.match(password, /[A-Z]/);
    assert.match(password, /\d/);
    assert.match(password, /[^A-Za-z0-9]/);
    assert.doesNotMatch(password, /[Il1O0o]/);
  }
  assert.match(generator.generate({ length: 30, symbols: false, upper: false }).password, /^[a-z2-9]{30}$/);
  assert.equal(generator.generate({ length: 20, maxLength: 12 }).password.length, 12, 'field limit wins');
  assert.equal(generator.wordlist().length, 7776);
  const phrase = generator.generate({ passphrase: true, words: 6, capitalize: true, number: true });
  assert.match(phrase.password, /^([A-Z][a-z]+(-[a-z]+)?\d?-?){6,}$/);
  assert.ok(phrase.bits >= 77);
  const score = async (p, hints) => (await pw.strength(p, hints)).score;
  assert.ok((await score('Password123!')) <= 1);
  assert.ok((await score('Polska123')) <= 1);
  assert.ok((await score('zxcvbnm,./')) <= 2);
  assert.ok((await score(generator.generate({ length: 20 }).password)) === 5);
  assert.ok((await score('allegro.pl2024', ['allegro.pl'])) < (await score('xvqtplw.zk2024')));
  assert.equal((await pw.strength('')).score, 0);
}

function startOver() {
  pw.reset();
  assert.equal(pw.status().setup, false);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.vault.old-')), 'the old vault is kept, still encrypted');
}

(async () => {
  await vaultBasics();
  await rememberedKey();
  await damagedFile();
  sites();
  await saving();
  await idleAndClipboard();
  await masterChange();
  await auditAndLeaks();
  await csvFiles();
  oneTimeCodes();
  await generatorAndStrength();
  startOver();
  console.log('passwords.test.cjs OK');
})()
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }))
  .then(
    () => process.exit(0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
