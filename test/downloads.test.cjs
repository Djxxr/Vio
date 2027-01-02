'use strict';

const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-dl-'));
const chosen = path.join(root, 'chosen');
fs.writeFileSync(
  path.join(root, 'downloads-config.json'),
  JSON.stringify({ folder: path.join(root, 'old'), askWhere: true }),
);
let answer = 1;
const electron = {
  app: { getPath: () => root, getLocale: () => 'en', getPreferredSystemLanguages: () => ['en'] },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {
    showMessageBox: async () => ({ response: answer }),
    showSaveDialog: async () => ({ filePath: path.join(chosen, 'tor.pdf') }),
  },
  shell: {},
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? electron : load.call(this, id, ...rest);
};
const downloads = require('../electron/data/downloads.cjs');
const tick = () => new Promise((r) => setTimeout(r, 20));

function start(ses, name, page) {
  const item = new EventEmitter();
  let state = 'progressing';
  Object.assign(item, {
    pause() {},
    resume() {},
    cancel() {
      state = 'cancelled';
      item.emit('done', {}, state);
    },
    getState: () => state,
    getFilename: () => name,
    getURL: () => `https://dl.example/${name}`,
    getTotalBytes: () => 1,
    getReceivedBytes: () => 1,
    setSavePath(p) {
      item.savePath = p;
    },
    finish() {
      fs.writeFileSync(item.savePath, 'x');
      state = 'completed';
      item.emit('done', {}, state);
    },
  });
  ses.emit('will-download', {}, item, page);
  return item;
}

(async () => {
  downloads.setConfig({ folder: chosen, askWhere: false });
  assert.deepEqual(downloads.getConfig(), { folder: chosen, askWhere: false });
  const onDisk = JSON.parse(fs.readFileSync(path.join(root, 'downloads-config.json'), 'utf8'));
  assert.equal(onDisk.folder, chosen);

  const ses = new EventEmitter();
  downloads.attachToSession(ses, {});

  // Electron accepts the path only during the event, so it must be set before any question.
  const exe = start(ses, 'setup.exe');
  assert.equal(exe.savePath, path.join(chosen, 'setup.exe.part'));
  await tick();
  exe.finish();
  assert.equal(fs.existsSync(path.join(chosen, 'setup.exe')), true);

  const a = start(ses, 'a.zip');
  const b = start(ses, 'a.zip');
  assert.notEqual(a.savePath, b.savePath);
  await tick();
  a.finish();
  b.finish();
  assert.deepEqual(fs.readdirSync(chosen).sort(), ['a (1).zip', 'a.zip', 'setup.exe']);
  assert.equal(
    downloads.list().every((r) => r.state === 'completed'),
    true,
  );

  // The file is complete before the question is answered.
  const quick = start(ses, 'quick.exe');
  quick.finish();
  await tick();
  assert.equal(fs.existsSync(path.join(chosen, 'quick.exe')), true);
  assert.equal(
    downloads.list().every((r) => r.state === 'completed'),
    true,
  );

  // A tab opened by a link only for a file tells its window, so that it does not stay there empty.
  const told = [];
  const tab = (id, url) => ({
    id,
    mainFrame: { url },
    isDestroyed: () => false,
    hostWebContents: { send: (...args) => told.push(args) },
  });
  start(ses, 'empty.pdf', tab(7, '')).finish();
  start(ses, 'page.pdf', tab(8, 'https://dl.example/')).finish();
  await tick();
  assert.deepEqual(told, [['shell:downloads-only', 7]]);

  // Tor downloads never reach downloads.json, also when a normal one is saved later.
  const torSes = new EventEmitter();
  downloads.attachToSession(torSes, { tor: true });
  const torItem = start(torSes, 'tor.pdf');
  assert.equal(path.dirname(torItem.savePath), path.join(root, 'tor-downloads'));
  assert.equal(torItem.savePath.includes('tor.pdf'), false);
  await tick();
  torItem.finish();
  start(ses, 'after.zip').finish();
  await tick();
  assert.equal(
    downloads.list().some((r) => r.tor && r.state === 'completed'),
    true,
  );
  assert.equal(fs.existsSync(path.join(chosen, 'tor.pdf')), true);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tor-downloads')), []);
  const list = fs.readFileSync(path.join(root, 'downloads.json'), 'utf8');
  assert.match(list, /after\.zip/);
  assert.doesNotMatch(list, /tor\.pdf/);

  answer = 0;
  start(ses, 'bad.exe').finish();
  await tick();
  assert.equal(
    fs.readdirSync(chosen).some((f) => f.startsWith('bad')),
    false,
  );
  assert.equal(
    downloads.list().some((r) => r.filename === 'bad.exe'),
    false,
  );

  start(torSes, 'no.pdf').finish();
  await tick();
  assert.deepEqual(fs.readdirSync(path.join(root, 'tor-downloads')), [], 'refused → nothing left');

  for (const [name, saved] of [
    ['faktura.exe.', 'faktura.exe'],
    ['faktura.exe  ', 'faktura.exe'],
    ['a\\..\\b.txt', 'b.txt'],
    ['../../b.txt', 'b.txt'],
    ['notatka.txt:evil.exe', 'notatka.txt_evil.exe'],
    ['zdj\u202egpj.exe', 'zdjgpj.exe'],
    ['CON.txt', '_CON.txt'],
    ['', 'download'],
    ['...', 'download'],
  ])
    assert.equal(downloads.safeName(name), saved, name);
  const page = {};
  assert.equal(downloads.mayStart(page, 0), true, 'one file on its own');
  assert.equal(downloads.mayStart(page, 0), false, 'the next one needs a yes');
  const now = Date.now();
  for (let i = 0; i < 10; i++) assert.equal(downloads.mayStart(page, now, now), true);
  assert.equal(downloads.mayStart(page, now, now), false, 'a click is not for ever');
  assert.equal(downloads.mayStart(page, now + 1, now + 60_000), false);

  // An extension may sort files into folders, inside the one for downloads only.
  downloads.setConfig({ folder: path.join(root, 'sorted'), askWhere: false });
  let sorted;
  ses.downloadURL = (url) => (sorted = start(ses, url.split('/').pop()));
  void downloads.start(ses, 'https://dl.example/kot.jpg', { filename: 'zdjęcia/koty/kot.jpg' });
  await tick();
  assert.equal(sorted.savePath, path.join(root, 'sorted', 'zdjęcia', 'koty', 'kot.jpg.part'));
  sorted.finish();
  await tick();
  assert.ok(fs.existsSync(path.join(root, 'sorted', 'zdjęcia', 'koty', 'kot.jpg')));
  for (const bad of ['../x.jpg', 'a/../../x.jpg', '/etc/x.jpg', 'C:\\x\\y.jpg', 'a/ .. /x.jpg', './x.jpg'])
    await assert.rejects(downloads.start(ses, 'https://dl.example/x.jpg', { filename: bad }), /Invalid filename/, bad);

  const long = downloads.safeName(`${'a'.repeat(500)}.exe`);
  assert.ok(long.length <= 200 && long.endsWith('.exe'));
  assert.ok(downloads.isRiskyName(downloads.safeName('faktura.exe.')));
  assert.ok(downloads.isRiskyName('x.hta') && !downloads.isRiskyName('x.pdf'));

  fs.rmSync(root, { recursive: true, force: true });
  console.log('downloads.test.cjs OK');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
