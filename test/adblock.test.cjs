'use strict';

/** Adblock engine wrapper with the real Ghostery engine and small local filter lists. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-adblock-'));
const RESOURCES = JSON.stringify({
  scriptlets: [
    {
      name: 'edit.js',
      aliases: [],
      dependencies: ['path.fn'],
      requiresTrust: false,
      body: 'function edit(x) { new Path(); }',
    },
    {
      name: 'replace-node-text.js',
      aliases: ['rpnt.js'],
      dependencies: [],
      requiresTrust: true,
      body: 'function replaceNodeText() {}',
    },
    { name: 'path.fn', aliases: [], dependencies: [], requiresTrust: false, body: 'class Path {}' },
  ],
  redirects: [],
});
const YT_RULES = `www.youtube.com##+js(edit, a)
www.youtube.com##+js(edit, b)
www.youtube.com##+js(rpnt, script, x, y)
!#if env_firefox
www.youtube.com##+js(edit, firefox)
!#endif
/\\.googlevideo\\.com\\/videoplayback\\?expire=17/$xhr,3p,domain=www.youtube.com
`;
const handlers = {};
let downloads = [];
let answer;
const session = {
  webRequest: {
    onBeforeRequest: (_f, fn) => (session.check = fn),
    onHeadersReceived() {},
    onCompleted() {},
  },
  registerPreloadScript: () => 'id',
  unregisterPreloadScript() {},
  getPreloadScripts: () => [],
};
const electron = {
  app: { getPath: () => userData },
  net: {
    fetch: async (url) => {
      downloads.push(url);
      return answer(url);
    },
  },
  ipcMain: { handle: (name, fn) => (handlers[name] = fn), removeHandler() {} },
  webContents: { fromId: () => null },
};
const load = Module._load;
Module._load = function patched(id, ...rest) {
  return id === 'electron' ? electron : load.call(this, id, ...rest);
};
const adblock = require('../electron/adblock-plus.cjs');

function blocked(url, page, type = 'image') {
  if (!session.check) return false; // blocking is off
  let res;
  session.check({ id: 1, url, resourceType: type, frame: { top: { url: page } }, referrer: page }, (r) => (res = r));
  return Boolean(res.cancel);
}
const css = (page) =>
  adblock.getDocumentStartCosmetics({ processId: 1, frameId: 1, senderFrame: { top: { url: page } } }, page);

(async () => {
  adblock.attachToSession(session);
  answer = (url) =>
    /resources|redirect/i.test(url) && !adblock.LIST_URLS.includes(url)
      ? new Response(RESOURCES)
      : new Response(YT_RULES + '||ads.example^\n||tracker.example^$third-party\n');
  let r = await adblock.init({ force: true });
  assert.equal(r.ok, true, r.error);

  const A = 'https://news.com.pl/';
  const B = 'https://inny.com.pl/';
  assert.equal(blocked('https://ads.example/1.png', A), true);

  // Exception = the page, not the address of the ad, and only that page
  adblock.setConfig({ exceptions: ['news.com.pl'] });
  assert.equal(blocked('https://ads.example/1.png', A), false);
  assert.equal(blocked('https://ads.example/1.png', B), true);
  adblock.setConfig({ exceptions: ['com.pl'] });
  assert.equal(blocked('https://ads.example/1.png', A), true, 'com.pl is not a site');
  adblock.setConfig({ exceptions: [] });
  assert.equal(blocked('https://ads.example/1.png', A), true);

  // Own rules: apply (also to the site itself) and stop applying once removed
  adblock.setConfig({ customRules: ['||mine.example^', 'news.com.pl##.x', '||news.com.pl/reklama^'] });
  assert.equal(blocked('https://mine.example/1.png', A), true);
  assert.equal(blocked('https://news.com.pl/reklama', A), true);
  assert.match(css(A).styles, /\.x/);
  adblock.setConfig({ customRules: [] });
  assert.equal(blocked('https://mine.example/1.png', A), false);
  assert.equal(blocked('https://news.com.pl/reklama', A), false);
  assert.doesNotMatch(css(A).styles, /\.x/);

  // Tracker check for cookies works with blocking off too
  adblock.setConfig({ enabled: false });
  assert.equal(blocked('https://ads.example/1.png', A), false);
  assert.equal(adblock.isTracker('https://tracker.example/p', A, 'image'), true);
  assert.equal(adblock.isTracker('https://cdn.example/p', A, 'image'), false);
  adblock.setConfig({ enabled: true });

  // YouTube: everything at document_start (later is too late for the rules that keep ads out
  // of the player's request); editing inline scripts happens in the preload's own world.
  const YT = 'https://www.youtube.com/watch?v=1';
  const yt = css(YT);
  assert.ok(yt.scripts.some((x) => x.includes('`a`')) && yt.scripts.some((x) => x.includes('`b`')));
  assert.ok(yt.isolated.length > 0 && yt.isolated.every((x) => x.includes('replaceNodeText')));
  assert.equal(yt.scripts.some((x) => x.includes('replaceNodeText')), false);
  assert.equal(yt.scripts.some((x) => x.includes('`firefox`')), false, 'rules for other browsers stay out');
  // …and nothing a second time from Ghostery's own late pass
  let late = 0;
  await handlers['@ghostery/adblocker/inject-cosmetic-filters'](
    { processId: 1, frameId: 1, senderFrame: { top: { url: YT } }, sender: { session, insertCSS() {}, executeJavaScript: async () => late++ } },
    YT,
    undefined,
  );
  assert.equal(late, 0);

  // Dead video addresses that YouTube hands out to hold the player are filtered, real ones never
  const video = (expire) => blocked(`https://r1.googlevideo.com/videoplayback?expire=${expire}&x=1`, YT, 'xhr');
  assert.equal(video(1700000000), true);
  assert.equal(video(Math.floor(Date.now() / 1000) + 3600), false);

  // An engine built by an older Vio (other rules) is not used again
  assert.equal(adblock.listsNeedRefresh(), false);
  const meta = path.join(userData, 'adblock-lists', 'meta.json');
  const { build, ...old } = JSON.parse(fs.readFileSync(meta, 'utf8'));
  assert.ok(build);
  fs.writeFileSync(meta, JSON.stringify(old));
  assert.equal(adblock.listsNeedRefresh(), true);

  // "Update now" really downloads; a normal rebuild uses the files from today
  downloads = [];
  await adblock.init({ force: true });
  assert.equal(downloads.length, 0);
  // One dead list and one Wi-Fi login page: the others update, those two keep the old copy
  const [dead, html] = adblock.LIST_URLS;
  answer = (url) =>
    url === dead
      ? new Response('', { status: 500 })
      : url === html
        ? new Response('<!DOCTYPE html><p>login')
        : /filters|serverlist|adblock/.test(url) && adblock.LIST_URLS.includes(url)
          ? new Response('||new.example^\n')
          : new Response('{"scriptlets":[],"redirects":[]}');
  r = await adblock.init({ force: true, download: true });
  assert.equal(r.ok, true, r.error);
  assert.ok(downloads.length >= adblock.LIST_URLS.length);
  assert.equal(blocked('https://new.example/1.png', A), true);
  assert.equal(blocked('https://ads.example/1.png', A), true);
  // Everything unreachable: the running engine stays
  answer = () => {
    throw new Error('offline');
  };
  r = await adblock.init({ force: true, download: true });
  assert.equal(r.ok, true);
  assert.equal(blocked('https://new.example/1.png', A), true);

  // Trackers switch removes EasyPrivacy
  const all = adblock.getStatus().ruleHosts;
  adblock.setConfig({ trackers: false });
  assert.equal(adblock.getStatus().ruleHosts, all - 1);

  // Counters are saved
  const { blockedCount } = adblock.getStatus();
  adblock.flushStats();
  const stats = JSON.parse(fs.readFileSync(path.join(userData, 'adblock-lists', 'stats.json'), 'utf8'));
  assert.equal(stats.total, blockedCount);
  assert.ok(blockedCount > 0);

  console.log('adblock.test.cjs OK');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
