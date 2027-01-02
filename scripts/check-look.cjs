'use strict';

// Opens Vio in the layouts people really use and looks for anything cut, covered, pale or nameless.
//   node scripts/check-look.cjs <vio>        for throwaway profiles only, like check-packaged.cjs
// BREAK=1 puts back three faults on purpose, and the check has to see all of them.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cdp = require('./bench/cdp.cjs');

const bin = process.argv[2];
const windows = process.platform === 'win32';
const port = 9300 + (process.pid % 150);
const AUDIT = fs.readFileSync(path.join(__dirname, 'look-audit.js'), 'utf8');
const KEY = 'moja-przegladarka-v8';
const { sleep } = cdp;

const COMMON = {
  theme: 'midnight',
  themeFollowSystem: false,
  uiLocale: 'pl',
  sidebarMode: 'on',
  sidebarPush: false,
  bookmarksBarMode: 'always',
  tabsPlace: 'top',
  uiDensity: 'comfortable',
};
const LAYOUTS = [
  ['as installed, Polish', {}, 1300, 800],
  ['as installed, English', { uiLocale: 'en' }, 1300, 800],
  ['light', { theme: 'paper' }, 1300, 800],
  ['black, large window', { theme: 'black' }, 1900, 1000],
  ['tabs on the side, bar always', { tabsPlace: 'side' }, 1300, 800],
  [
    'tabs on the side, bar on the new tab',
    { tabsPlace: 'side', bookmarksBarMode: 'newtab' },
    1300,
    800,
  ],
  ['tabs on the side, no bar', { tabsPlace: 'side', bookmarksBarMode: 'never' }, 1300, 800],
  [
    'hidden sidebar that pushes, bar on the new tab',
    { sidebarMode: 'auto', sidebarPush: true, bookmarksBarMode: 'newtab' },
    1300,
    800,
  ],
  ['compact', { uiDensity: 'compact' }, 1300, 800],
  ['small window', { bookmarksBarMode: 'newtab' }, 800, 600],
  ['one and a half size', {}, 1950, 1200, 1.5],
];
const BROKEN = `.app .bookmarks-bar-slot { height: 8px !important; min-height: 0 !important }
  .home-clock, .home-date { color: #223 !important }
  .tab-add { position: relative } .tab-add::after { content: none }
  .bar { position: relative } .bar::after { content: ''; position: absolute; inset: 0; z-index: 99 }`;

let failed = 0;
async function main() {
  const flags = [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'];
  if (!windows) flags.push('--no-sandbox');
  const child = spawn(bin, flags, { stdio: 'ignore', detached: !windows });
  const target = await cdp.find(port, /index\.html/, 40_000);
  if (!target) throw new Error('the app opens no window');
  const page = await cdp.attach(target);
  // The welcome screens come after the first picture.
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    if (
      await page.ev(
        "(() => { const b = document.querySelector('.onb-skip'); b?.click(); return !!b; })()",
      )
    )
      break;
  }
  await sleep(3000);

  const names = [
    'YouTube',
    'Poczta',
    'Bardzo długa nazwa zakładki o niczym konkretnym',
    'Mapy',
  ].concat(['Discord', 'Allegro', 'Onet', 'Steam', 'Pogoda', 'Twitch', 'GitHub', 'Filmweb']);
  const bookmarks = names.map((title, i) => ({
    id: `b${i}`,
    title,
    url: `https://s${i}.example/`,
    createdAt: i,
    folderId: 'folder-bar',
  }));
  await page.ev(
    `window.shell.bookmarksReplace(${JSON.stringify({ bookmarks, folders: [], bookmarksBar: true })}).then(() => 1)`,
  );

  const look = async (layout, screen) => {
    if (process.env.BREAK)
      await page.ev(
        `(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(BROKEN)}; document.head.append(s); })()`,
      );
    const faults = JSON.parse(await page.ev(AUDIT));
    if (faults.length) failed += faults.length;
    for (const fault of faults) console.log(`FAIL  ${layout}, ${screen}: ${fault}`);
    if (process.env.SHOTS) {
      const { result } = await page.send('Page.captureScreenshot', { format: 'png' });
      const file = `${layout}-${screen}`.replace(/[^a-z0-9]+/gi, '-');
      fs.writeFileSync(
        path.join(process.env.SHOTS, `${file}.png`),
        Buffer.from(result.data, 'base64'),
      );
    }
    return faults;
  };
  const key = async (k, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp'])
      await page.send('Input.dispatchKeyEvent', {
        type,
        key: k,
        code,
        modifiers,
        windowsVirtualKeyCode:
          code.length === 4 ? code.charCodeAt(3) : { Escape: 27, Comma: 188 }[code],
      });
    await sleep(700);
  };
  const click = async (selector) => {
    const there = await page.ev(
      `(() => { const b = document.querySelector(${JSON.stringify(selector)}); b?.click(); return !!b; })()`,
    );
    await sleep(700);
    return there;
  };

  for (const [layout, settings, width, height, scale = 1] of LAYOUTS) {
    await page.ev(`(() => {
      const stored = JSON.parse(localStorage['${KEY}']);
      Object.assign(stored.state.settings, ${JSON.stringify({ ...COMMON, ...settings })});
      localStorage['${KEY}'] = JSON.stringify(stored);
      setTimeout(() => location.reload(), 50);
    })()`);
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: Math.round(width / scale),
      height: Math.round(height / scale),
      deviceScaleFactor: scale,
      mobile: false,
    });
    await sleep(3000);
    await key('t', 'KeyT', 2);
    const before = failed;
    await look(layout, 'new tab');
    for (const [screen, selector] of [
      ['menu', '.app-menu-trigger'],
      ['protection', '.adblock-btn'],
      ['downloads', '.dl-btn'],
      ['personalize', '.home-fab'],
    ]) {
      if (!(await click(selector))) continue;
      await look(layout, screen);
      await key('Escape', 'Escape');
      await sleep(300);
    }
    await key(',', 'Comma', 2);
    const sections = await page.ev("document.querySelectorAll('.pg-nav-item').length");
    if (!sections) {
      failed += 1;
      console.log(`FAIL  ${layout}: the settings do not open`);
    }
    for (let i = 0; i < sections; i++) {
      const name = await page.ev(
        `(() => { const b = document.querySelectorAll('.pg-nav-item')[${i}]; b.click(); return b.firstChild.textContent.trim(); })()`,
      );
      await sleep(350);
      await look(layout, `settings ${name}`);
    }
    if (failed === before) console.log(`ok    ${layout}`);
  }

  for (const tabsPlace of ['top', 'side']) {
    await page.ev(`(() => {
      const stored = JSON.parse(localStorage['${KEY}']);
      Object.assign(stored.state.settings, ${JSON.stringify({ ...COMMON, tabsPlace })});
      localStorage['${KEY}'] = JSON.stringify(stored);
      setTimeout(() => location.reload(), 50);
    })()`);
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1300,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(3000);
    for (let i = 0; i < 60; i++) {
      await page.ev("document.querySelector('.tab-add').click()");
      await sleep(40);
    }
    await sleep(900);
    const seen = await page.ev(`(() => {
      const inside = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return Boolean(at?.closest(selector));
      };
      return inside('.tab.active') && inside('.tab-add');
    })()`);
    if (!seen) failed += 1;
    console.log(
      seen ? 'ok   ' : 'FAIL ',
      `sixty tabs, ${tabsPlace}: the open tab and the plus are in sight`,
    );
  }

  await Promise.race([page.ev('window.shell.quitApp()'), sleep(500)]);
  await sleep(2000);
  try {
    if (windows)
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {}
  console.log(failed ? `${failed} faults` : 'nothing wrong');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
