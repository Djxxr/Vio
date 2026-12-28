'use strict';

const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const Module = require('node:module');

const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? { desktopCapturer: {} } : load.call(this, id, ...rest);
};
const share = require('../electron/security/screen-share.cjs');

const host = { isDestroyed: () => false };
function page() {
  const wc = new EventEmitter();
  return Object.assign(wc, {
    hostWebContents: host,
    reloads: 0,
    isDestroyed: () => false,
    getURL: () => 'https://meet.pl/x',
    reload: () => (wc.reloads += 1),
  });
}
const found = [{ source: { id: 'window:1:0', name: 'Notes' }, shown: { id: 'window:1:0' } }];
const sources = () => Promise.resolve(found);
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const sent = [];

(async () => {
  assert.equal(
    await share.askForScreen(page(), {}, 'https://meet.pl', sources),
    false,
    'nobody to ask',
  );
  share.setScreenAskHandler((m) => sent.push(m));

  const wc = page();
  const first = share.askForScreen(wc, { isMainFrame: true }, 'https://meet.pl', sources);
  await tick();
  const { askId, origin } = sent[0];
  assert.equal(origin, 'https://meet.pl');
  assert.equal(
    await share.askForScreen(wc, {}, 'https://meet.pl', sources),
    false,
    'one question at a time',
  );
  assert.equal(
    share.respond({}, askId, { id: 'window:1:0' }).ok,
    false,
    'another window cannot answer',
  );
  assert.equal(share.respond(host, askId, { id: 'window:1:0', audio: 'yes' }).ok, true);
  assert.equal(await first, true);
  assert.deepEqual(share.takeChoice(wc).source, found[0].source);
  assert.equal(share.takeChoice(wc), null, 'one consent, one recording');
  await tick(600);
  assert.equal(wc.reloads, 0);

  // Consent that is not used through the picker's choice (the old getUserMedia way) ends in a reload.
  const sly = page();
  const second = share.askForScreen(sly, {}, 'https://meet.pl', sources);
  await tick();
  share.respond(host, sent.at(-1).askId, { id: 'window:1:0' });
  assert.equal(await second, true);
  await tick(600);
  assert.equal(sly.reloads, 1);

  for (const choice of [null, { id: 'screen:9:9' }, { id: 5 }]) {
    const no = share.askForScreen(page(), {}, 'https://meet.pl', sources);
    await tick();
    share.respond(host, sent.at(-1).askId, choice);
    assert.equal(await no, false);
  }
  const left = page();
  const third = share.askForScreen(left, {}, 'https://meet.pl', sources);
  await tick();
  left.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(await third, false, 'the page went away');
  assert.equal(
    await share.askForScreen(page(), { isMainFrame: false }, 'https://meet.pl', sources),
    false,
    'not for frames',
  );
  console.log('screen-share.test.cjs OK');
})();
