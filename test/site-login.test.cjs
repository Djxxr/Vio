'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron'
    ? { BrowserWindow: { fromWebContents: () => null } }
    : load.call(this, id, ...rest);
};
const login = require('../electron/security/site-login.cjs');

function tab(url) {
  const sent = [];
  const host = { isDestroyed: () => false, send: (_channel, msg) => sent.push(msg) };
  const wc = Object.assign(new EventEmitter(), {
    id: 7,
    hostWebContents: host,
    isDestroyed: () => false,
    getURL: () => url,
  });
  login.watch(wc);
  return { wc, host, sent };
}
function challenge(t, url, auth = {}, first = true) {
  const result = { prevented: false, answer: undefined };
  login.onLogin(
    { preventDefault: () => (result.prevented = true) },
    t.wc,
    { url, firstAuthAttempt: first },
    { host: new URL(url).hostname, port: 443, isProxy: false, ...auth },
    (...args) => (result.answer = args),
    () => null,
  );
  return result;
}

const t = tab('https://work.example/');
assert.equal(challenge(t, 'https://evil.example/pixel').prevented, false);
assert.equal(t.sent.length, 0, 'another site inside a page asks nothing');

let r = challenge(t, 'https://work.example/');
const { askId } = t.sent[0];
assert.ok(r.prevented && t.sent[0].host === 'work.example' && !t.sent[0].insecure);
assert.equal(login.respond({}, askId, { name: 'a', password: 'b' }), false, 'another window');
assert.equal(r.answer, undefined);
assert.ok(login.respond(t.host, askId, { name: 'a', password: 'b' }));
assert.deepEqual(r.answer, ['a', 'b']);

r = challenge(t, 'https://work.example/', {}, false);
assert.equal(t.sent.at(-1).again, true);
t.wc.emit('did-start-navigation', { isMainFrame: true, url: 'https://other.example/' });
assert.deepEqual(r.answer, [], 'leaving the page takes the question away');
assert.equal(t.sent.at(-1).cancel, true);

assert.ok(challenge(t, 'https://other.example/').prevented, 'the page it is going to');

const p = tab('https://a.example/');
const proxy = { isProxy: true, host: 'proxy.work', port: 3128 };
r = challenge(p, 'https://a.example/', proxy);
assert.equal(p.sent[0].host, 'proxy.work:3128');
login.respond(p.host, p.sent[0].askId, { name: 'p', password: 'q' });
const q = tab('https://b.example/');
assert.deepEqual(
  challenge(q, 'https://b.example/', proxy).answer,
  ['p', 'q'],
  'asked once for all',
);
assert.equal(q.sent.length, 0);
challenge(q, 'https://b.example/', proxy, false);
assert.equal(q.sent.length, 1, 'a wrong answer is asked about again');
console.log('site-login.test.cjs OK');
