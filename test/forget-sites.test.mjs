import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createOpenSites, LEFT_MS } from '../src/features/forget/openSites.ts';

const require = createRequire(import.meta.url);
const { createForgetSites, clearSite } = require('../electron/data/forget-sites.cjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Which sites count as open.
{
  let time = 0;
  const pages = createOpenSites(() => time);
  const tab = (id, url, mode = 'normal') => ({ id, url, mode });
  const sites = ['onet.pl', 'bank.pl'];
  const open = (...tabs) => pages.look(sites, tabs).open;
  assert.deepEqual(open(tab('a', 'https://poczta.onet.pl/x'), tab('b', 'https://notonet.pl/')), [
    ['onet.pl', ['https://poczta.onet.pl']],
  ]);
  assert.deepEqual(
    open(tab('p', 'https://onet.pl/', 'private'), tab('t', 'https://onet.pl/', 'tor')),
    [],
  );
  open(tab('a', 'https://onet.pl/'));
  time += 60_000;
  assert.equal(open(tab('a', 'https://accounts.google.com/')).length, 1, 'signing in elsewhere');
  time += LEFT_MS;
  assert.deepEqual(open(tab('a', 'https://accounts.google.com/')), [], 'left for good');
  open(tab('a', 'https://onet.pl/'));
  assert.deepEqual(open(tab('b', 'https://x.pl/')), [], 'the tab was closed');
}

// Only the site itself loses anything.
{
  const removed = [];
  let cleared = null;
  await clearSite(
    {
      cookies: {
        get: async () => [
          { name: 'a', domain: '.onet.pl', path: '/', secure: true },
          { name: 'b', domain: 'poczta.onet.pl', path: '/p' },
          { name: 'c', domain: '.notonet.pl', path: '/' },
          { name: 'd', domain: 'onet.pl.evil.com', path: '/' },
        ],
        remove: async (url, name) => removed.push(`${name} ${url}`),
      },
      clearData: async (what) => (cleared = what),
    },
    'onet.pl',
    ['https://sport.onet.pl', 'https://wp.pl', 'zepsute'],
  );
  assert.deepEqual(removed, ['a https://onet.pl/', 'b http://poczta.onet.pl/p']);
  assert.ok(cleared.origins.includes('https://sport.onet.pl'));
  assert.ok(cleared.origins.every((o) => /^https?:\/\/([a-z]+\.)?onet\.pl$/.test(o)));
}

// When it happens.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-forget-'));
const file = path.join(dir, 'f.json');
const done = [];
const told = [];
let busy = false;
const make = () =>
  createForgetSites({
    file,
    write: fs.writeFileSync,
    sessions: () => ['main', 'second'],
    inUse: () => busy,
    tell: (site, from) => told.push([site, from]),
    clear: async (ses, site, origins) => done.push([ses, site, origins.join()]),
    graceMs: 30,
  });
const f = make();
const onet = ['onet.pl', ['https://onet.pl']];
f.report(1, [onet]);
f.report(2, [onet]);
f.report(1, []);
await wait(60);
assert.deepEqual([done, told], [[], []], 'still open in another window');
f.windowClosed(2);
f.report(1, [onet]);
await wait(60);
assert.deepEqual(done, [], 'opened again in time');
f.report(1, [['onet.pl', ['https://poczta.onet.pl']]]);
f.report(1, []);
assert.deepEqual(told.at(-1), ['onet.pl', 1]);
assert.ok(fs.existsSync(file), 'written down until it is done');
await wait(60);
assert.deepEqual(done, [
  ['main', 'onet.pl', 'https://onet.pl,https://poczta.onet.pl'],
  ['second', 'onet.pl', 'https://onet.pl,https://poczta.onet.pl'],
]);
assert.ok(!fs.existsSync(file));

done.length = 0;
f.report(1, [onet]);
f.report(1, []);
f.keep('onet.pl');
await wait(60);
assert.deepEqual(done, [], 'undo');

busy = true;
f.report(1, [onet]);
f.report(1, []);
await wait(60);
assert.deepEqual(done, [], 'a page of it still runs');

// The program was killed: the next start finishes it.
busy = false;
fs.writeFileSync(file, '{"wp.pl":["https://poczta.wp.pl"],"com.pl":[],"../x":[]}');
await make().finish();
assert.deepEqual(
  done.map((x) => x[1]),
  ['wp.pl', 'wp.pl'],
);
assert.ok(!fs.existsSync(file));
fs.writeFileSync(file, 'zepsute');
await make().finish();
fs.rmSync(dir, { recursive: true, force: true });
console.log('forget-sites.test.mjs: ok');
process.exit(0);
