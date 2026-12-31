'use strict';

// The guard of pages that an extension drives: asks before banks, payments and signing in, and a pause
// stops everything.
const assert = require('node:assert/strict');
const { createPageGuard, actionOf } = require('../electron/extensions/page-guard.cjs');
const { kindOfAddress } = require('../electron/extensions/guarded-sites.cjs');

for (const [url, kind] of [
  ['https://online.mbank.pl/pl/Login', 'bank'],
  ['https://mbank.pl.evil.com/', ''],
  ['https://checkout.stripe.com/pay', 'payment'],
  ['https://accounts.google.com/x', 'signin'],
  ['https://allegro.pl/logowanie', 'signin'],
  ['https://example.com/en/account/sign-in?x=1', 'signin'],
  ['https://example.com/blog/how-to-login-safely', ''],
  ['https://auth0.com/docs', ''],
  ['https://id.wikipedia.org/', ''],
  ['about:blank', ''],
  ['', ''],
])
  assert.equal(kindOfAddress(url), kind, url);

assert.equal(actionOf('Input.dispatchMouseEvent', { type: 'mousePressed' }), 'click');
assert.equal(actionOf('Input.dispatchMouseEvent', { type: 'mouseMoved' }), '');
assert.equal(actionOf('Input.insertText', { text: 'secret' }), 'type');
assert.equal(actionOf('Runtime.evaluate', {}), 'read');
assert.equal(actionOf('Runtime.enable', {}), '');

const pilot = { id: 'pilot' };
const other = { id: 'other' };
let time = Date.now();
let asked = [];
let say = 'no';
let field = '';
const saved = { pilot: [], other: [] };
const guard = createPageGuard({
  ask: async (ext, _tab, where) => {
    asked.push([ext.id, where.site, where.kind]);
    return say;
  },
  allowedSites: (id) => saved[id],
  allowSite: (id, site) => saved[id].push(site),
  fieldsOf: async () => field,
  now: () => time,
});
const tab = () => ({ getURL: () => page.url, isDestroyed: () => false });
const page = { url: '' };
const no = (promise) => assert.rejects(promise, /did not allow/);

(async () => {
  const t = tab();
  page.url = 'https://shop.pl/';
  await guard.pass(pilot, t);
  assert.deepEqual(asked, []);

  page.url = 'https://ipko.pl/a';
  assert.equal(guard.mayHear(pilot, t, 'Network.requestWillBeSent', {}), false);
  assert.equal(guard.mayHear(pilot, t, 'Page.loadEventFired', {}), true);
  await no(Promise.all([guard.pass(pilot, t), guard.pass(pilot, t)]));
  await no(guard.pass(pilot, t));
  assert.deepEqual(asked, [['pilot', 'ipko.pl', 'bank']], 'one question, and a no lasts');
  await no(guard.pass(other, t));
  assert.equal(asked.length, 2, 'every extension is asked about on its own');

  time += 130_000;
  say = 'once';
  await guard.pass(pilot, t);
  await guard.pass(pilot, t);
  assert.equal(asked.length, 3);
  assert.equal(guard.mayHear(pilot, t, 'Network.requestWillBeSent', {}), true);

  asked = [];
  page.url = 'https://shop.pl/';
  const toBank = { request: { url: 'https://online.mbank.pl/' } };
  assert.equal(guard.mayHear(pilot, t, 'Network.requestWillBeSent', toBank), false);
  time += 1000;
  field = 'signin';
  say = 'site';
  await guard.pass(pilot, t);
  assert.deepEqual(saved.pilot, ['shop.pl']);
  await guard.pass(pilot, tab());
  assert.equal(asked.length, 1, 'always here holds in every tab');

  time += 1000;
  page.url = 'https://slow.pl/';
  field = null;
  say = 'no';
  await no(guard.pass(pilot, t));
  assert.equal(asked.at(-1)[1], 'slow.pl', 'a page that does not answer is not trusted');

  page.url = 'https://shop.pl/';
  guard.setPaused(t, true);
  await assert.rejects(guard.pass(pilot, t), /paused/);
  guard.setPaused(t, false);
  await guard.pass(pilot, t);

  guard.note(pilot, t, 'click');
  guard.note(pilot, t, 'click');
  guard.note(pilot, t, 'type');
  assert.deepEqual(
    guard.actions('pilot').map((a) => [a.site, a.action, a.count]),
    [
      ['shop.pl', 'click', 2],
      ['shop.pl', 'type', 1],
    ],
  );
  time += 36 * 3600_000;
  assert.deepEqual(guard.actions('pilot'), [], 'only today');
  console.log('page-guard.test.cjs: ok');
})();
