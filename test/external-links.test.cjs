'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');

const boxes = [];
const opened = [];
let reply = { response: 0, checkboxChecked: false };
const load = Module._load;
Module._load = function patched(id, ...rest) {
  if (id !== 'electron') return load.call(this, id, ...rest);
  return {
    app: {
      getApplicationNameForProtocol: () => 'Steam',
      getPreferredSystemLanguages: () => ['en'],
    },
    dialog: { showMessageBox: async (_win, box) => (boxes.push(box), reply) },
    shell: { openExternal: async (url) => void opened.push(url) },
    BrowserWindow: { fromWebContents: () => ({}) },
  };
};
const { openExternalLink } = require('../electron/security/external-links.cjs');

const saved = {};
const security = {
  getSitePermissions: (_ses, origin, [key]) => ({ [key]: saved[origin + key] }),
  setSitePermission: (_ses, origin, key) => (saved[origin + key] = 'allow'),
};
let clickedAt = Date.now();
const page = (url) => ({ isDestroyed: () => false, getURL: () => url, session: {} });
const tab = page('https://loop.example/');
const open = (url, from) =>
  openExternalLink(url, page(from), {
    security,
    lastGesture: () => clickedAt,
    activeWindow: () => null,
  });

(async () => {
  await open('steam://run/1', 'https://games.example/');
  assert.equal(opened.length, 0);
  reply = { response: 1, checkboxChecked: true };
  await open('steam://run/1', 'https://games.example/');
  await open('steam://run/2', 'https://games.example/');
  assert.deepEqual([opened.length, boxes.length], [2, 2], 'always for this site');

  await open('mailto:a@b.pl', 'https://games.example/');
  await open('steam://run/3', 'https://other.example/');
  assert.equal(boxes.length, 4, 'another kind of link and another site are asked about');
  clickedAt = 0;
  await open('steam://run/1', 'https://games.example/');
  assert.equal(boxes.length, 5, 'nothing starts by itself');
  await open('steam://run/1', 'http://games.example/');
  assert.equal(boxes.at(-1).checkboxLabel, undefined, 'nothing is remembered without https');
  clickedAt = Date.now();
  const again = () =>
    openExternalLink('steam://run/9', tab, {
      security,
      lastGesture: () => clickedAt,
      activeWindow: () => null,
    });
  const before = boxes.length;
  reply = { response: 0 };
  await again();
  await again();
  assert.equal(boxes.length, before + 1, 'one question for one click');
  clickedAt += 1;
  await again();
  assert.equal(boxes.length, before + 2);
  console.log('external-links.test.cjs OK');
})();
