'use strict';

/** Download folder setting, risky files and names, against a minimal fake of Electron. */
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
const downloads = require('../electron/downloads.cjs');
const tick = () => new Promise((r) => setTimeout(r, 20));

function start(ses, name) {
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
  ses.emit('will-download', {}, item);
  return item;
}

(async () => {
  // The saved setting used to be read back over the new one, so it never changed.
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

  // Same name twice at once → two files.
  const a = start(ses, 'a.zip');
  const b = start(ses, 'a.zip');
  assert.notEqual(a.savePath, b.savePath);
  await tick();
  a.finish();
  b.finish();
  assert.deepEqual(fs.readdirSync(chosen).sort(), ['a (1).zip', 'a.zip', 'setup.exe']);
  assert.equal(downloads.list().every((r) => r.state === 'completed'), true);

  // The file is complete before the question is answered.
  const quick = start(ses, 'quick.exe');
  quick.finish();
  await tick();
  assert.equal(fs.existsSync(path.join(chosen, 'quick.exe')), true);
  assert.equal(downloads.list().every((r) => r.state === 'completed'), true);

  // Tor downloads never reach downloads.json, also when a normal one is saved later.
  const torSes = new EventEmitter();
  downloads.attachToSession(torSes, { tor: true });
  const torItem = start(torSes, 'tor.pdf');
  // The path is set during the event, under a name that says nothing about the file.
  assert.equal(path.dirname(torItem.savePath), path.join(root, 'tor-downloads'));
  assert.equal(torItem.savePath.includes('tor.pdf'), false);
  await tick();
  torItem.finish();
  start(ses, 'after.zip').finish();
  await tick();
  assert.equal(downloads.list().some((r) => r.tor && r.state === 'completed'), true);
  assert.equal(fs.existsSync(path.join(chosen, 'tor.pdf')), true);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tor-downloads')), []);
  const list = fs.readFileSync(path.join(root, 'downloads.json'), 'utf8');
  assert.match(list, /after\.zip/);
  assert.doesNotMatch(list, /tor\.pdf/);

  // "Cancel" in the risky-file question leaves nothing behind.
  answer = 0;
  start(ses, 'bad.exe').finish();
  await tick();
  assert.equal(fs.readdirSync(chosen).some((f) => f.startsWith('bad')), false);
  assert.equal(downloads.list().some((r) => r.filename === 'bad.exe'), false);

  start(torSes, 'no.pdf').finish();
  await tick();
  assert.deepEqual(fs.readdirSync(path.join(root, 'tor-downloads')), [], 'refused → nothing left');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('downloads.test.cjs OK');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
