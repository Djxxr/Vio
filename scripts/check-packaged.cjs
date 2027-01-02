'use strict';

// Drives a packaged Vio like a user would. For throwaway profiles only: it writes into the real one.
//   node scripts/check-packaged.cjs fill <vio> <state.json>     puts data into the profile (run with the old version)
//   node scripts/check-packaged.cjs verify <vio> <state.json>   the new version has to find all of it, and work
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cdp = require('./bench/cdp.cjs');

const [stage, bin, stateFile] = process.argv.slice(2);
const windows = process.platform === 'win32';
const SITE = 'https://example.com/';
const MASTER = 'Green-Cat-Drinks-92!';
let port = 9500 + (process.pid % 300);
let failed = 0;

function check(name, ok, info = '') {
  if (!ok) failed += 1;
  console.log(ok ? 'ok  ' : 'FAIL', name, info);
}

async function start(...args) {
  port += 1;
  const flags = [`--remote-debugging-port=${port}`, '--remote-allow-origins=*', ...args];
  if (!windows) flags.push('--no-sandbox');
  let output = '';
  const child = spawn(bin, flags, { stdio: ['ignore', 'pipe', 'pipe'], detached: !windows });
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const target = await cdp.find(port, /index\.html/, 40_000);
  if (!target) {
    console.log(output.slice(-3000));
    check('the app opens a window', false);
    process.exit(1);
  }
  const page = await cdp.attach(target);
  const errors = [];
  page.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception?.description || d.text).slice(0, 200));
    }
    if (m.method === 'Log.entryAdded' && /Content Security Policy/i.test(m.params.entry.text)) {
      errors.push(m.params.entry.text.slice(0, 200));
    }
  });
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  for (let i = 0; i < 40; i++) {
    await cdp.sleep(500);
    await page.ev("document.querySelector('.onb-skip')?.click()");
    if (await page.ev("!!document.querySelector('#omnibox-input')")) break;
  }
  await cdp.sleep(2500);
  return { child, page, errors, output: () => output };
}

async function stop(app) {
  await Promise.race([app.page.ev('window.shell.quitApp()'), cdp.sleep(500)]);
  await cdp.sleep(4000);
  try {
    if (windows)
      execFileSync('taskkill', ['/pid', String(app.child.pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-app.child.pid, 'SIGKILL');
  } catch {}
  await cdp.sleep(1000);
}

const shell = async (page, call) => {
  const text = await page.ev(`(async()=>JSON.stringify(await window.shell.${call}))()`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

async function visit(page, url) {
  await page.ev("document.querySelector('#omnibox-input').focus()");
  const key = (type, more) => page.send('Input.dispatchKeyEvent', { type, ...more });
  await key('keyDown', {
    key: 'a',
    code: 'KeyA',
    modifiers: 2,
    windowsVirtualKeyCode: 65,
    commands: ['selectAll'],
  });
  await key('keyUp', { key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  await page.send('Input.insertText', { text: url });
  await cdp.sleep(300);
  await key('keyDown', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await key('keyUp', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp.sleep(3000);
}

async function tab(re) {
  const target = await cdp.find(port, re, 15_000);
  return target ? cdp.attach(target) : null;
}

async function read(page) {
  return {
    bookmarks: await shell(page, 'bookmarksGet()'),
    history: (await shell(page, 'historyList({ limit: 200 })')).items?.map((i) => i.url).sort(),
    passwords: await shell(
      page,
      `passwordsUnlock(${JSON.stringify(MASTER)}, false).then(() => window.shell.passwordsList(''))`,
    ),
    password: await shell(
      page,
      "passwordsList('').then((l) => window.shell.passwordsGet(l[0].id))",
    ),
    notes: (await shell(page, 'notesList()')).notes?.map((n) => n.body),
    permissions: await shell(page, 'permissionsList()'),
    settings: await page.ev(`(() => {
      const all = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage[k]]));
      for (const k in all) try { all[k] = JSON.parse(all[k]); } catch {}
      // The welcome screen is skipped by this script, at its own pace.
      for (const k in all) delete all[k]?.state?.settings?.onboardingDone;
      // The version whose news were shown: every update changes it.
      delete all['vio-news-seen'];
      return all;
    })()`),
  };
}

async function shot(page, name) {
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  if (r.result?.data)
    fs.writeFileSync(`${stateFile}.${name}.png`, Buffer.from(r.result.data, 'base64'));
}

async function fill() {
  const app = await start();
  const { page } = app;
  await shell(
    page,
    "bookmarksReplace({bookmarks:[{id:'b1',url:'https://a.example/',title:'One',createdAt:1},{id:'b2',url:'https://b.example/',title:'Two',createdAt:2}],folders:[],bookmarksBar:true})",
  );
  await shell(page, `passwordsSetup(${JSON.stringify(MASTER)}, false)`);
  await shell(
    page,
    "passwordsAdd({origin:'https://bank.example',username:'jan',password:'Some#1234567'})",
  );
  await shell(page, "notesCreate({title:'n',body:'text'})");
  await visit(page, SITE);
  const site = await tab(/example\.com/);
  check('a page opens', Boolean(site));
  await site.ev(
    "document.cookie='login=yes; max-age=999999; secure; path=/'; localStorage.k='v'; 1",
  );
  await cdp.sleep(1500);
  fs.writeFileSync(stateFile, JSON.stringify(await read(page)));
  await stop(app);
}

async function shareScreen(page) {
  const site = await tab(/example\.com/);
  const ask = (call) =>
    site.ev(
      `Promise.race([${call}.then((s)=>{const n=s.getVideoTracks()[0].label;s.getTracks().forEach((t)=>t.stop());return 'stream '+n},(e)=>e.name),new Promise((r)=>setTimeout(r,15000,'timeout'))])`,
    );
  const answer = async (button) => {
    for (let i = 0; i < 40; i++) {
      await cdp.sleep(250);
      const n = await page.ev("document.querySelectorAll('.screen-grid button').length");
      if (!n) continue;
      if (button === 'share') await shot(page, 'picker');
      await page.ev(
        button === 'share'
          ? "document.querySelector('.screen-grid button').click(); setTimeout(() => document.querySelector('.screen-pick footer .primary').click(), 200)"
          : "document.querySelector('.screen-pick footer .ghost').click()",
      );
      return n;
    }
    return 0;
  };
  const modern = 'navigator.mediaDevices.getDisplayMedia({video:true})';
  let result = ask(modern);
  const offered = await answer('cancel');
  check('sharing: the picker lists something', offered > 0, offered);
  if (!offered) return;
  check('sharing: cancel shares nothing', /NotAllowed/.test(await result), await result);
  result = ask(modern);
  await answer('share');
  check('sharing: the chosen screen arrives', /^stream/.test(await result), await result);
}

/** A real click and real keys: the ones that a script sends to a page never reach the program itself. */
async function pageKeysFirst(page, site) {
  const at = JSON.parse(
    await page.ev(
      '(() => { const r = [...document.querySelectorAll("webview")].find((w) => /example\\.com/.test(w.getURL())).getBoundingClientRect(); const k = devicePixelRatio; return JSON.stringify([(screenX + r.right - 60) * k, (screenY + r.bottom - 60) * k]) })()',
    ),
  );
  const act = async (script) => {
    const { stdout, stderr } = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'
[W.U]::SetCursorPos(${at.map(Math.round).join(', ')}); [W.U]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W.U]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 700
${script}`,
      ],
      { encoding: 'utf8' },
    );
    await cdp.sleep(1500);
    return `${stdout} ${stderr}`.trim();
  };
  const press = (keys) => act(`(New-Object -ComObject WScript.Shell).SendKeys('${keys}')`);
  const find = () => page.ev("Boolean(document.querySelector('#find-in-page-input'))");
  await site.ev(
    "window.got = []; window.keep = true; addEventListener('keydown', (e) => { got.push(e.key); if (keep) e.preventDefault(); }); 1",
  );
  let said = await press('^f');
  let got = await site.ev("document.hasFocus() + ' ' + got.join()");
  check('Ctrl+F: the page comes first', /f/.test(got.slice(5)) && !(await find()), [at, said, got]);
  await site.ev('keep = false; 1');
  said = await press('^f');
  got = await site.ev('got.join()');
  check('Ctrl+F: Vio when the page does not want it', await find(), [said, got]);
  await shot(page, 'keys');
  await press('{ESC}');
  const before = await site.ev('devicePixelRatio');
  said = await act(
    '[W.U]::keybd_event(17, 0, 0, [UIntPtr]::Zero); [W.U]::mouse_event(0x0800, 0, 0, 120, [UIntPtr]::Zero); Start-Sleep -Milliseconds 300; [W.U]::keybd_event(17, 0, 2, [UIntPtr]::Zero)',
  );
  const after = await site.ev('devicePixelRatio');
  check('Ctrl and the wheel zoom the page', after > before, [said, before, after]);
}

async function startsWithSystem(page) {
  const first = await shell(page, 'loginStartGet()');
  const on = await shell(page, 'loginStartSet(true)');
  const off = await shell(page, 'loginStartSet(false)');
  check(
    'starts with the system when asked',
    first.supported && !first.on && on.on && !off.on,
    JSON.stringify([first, on, off]),
  );
}

/** What the old profile had and the new one shows differently. New fields are fine. */
function missing(old, now, at) {
  if (old && typeof old === 'object') {
    return Object.entries(old).flatMap(([k, v]) => missing(v, now?.[k], `${at}.${k}`));
  }
  return Object.is(old, now)
    ? []
    : [`${at}: ${String(old).slice(0, 80)} -> ${String(now).slice(0, 80)}`];
}

async function verify() {
  const app = await start();
  const { page } = app;
  const before = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const after = await read(page);
  for (const [name, value] of Object.entries(before)) {
    const lost = missing(value, after[name], name);
    check(`kept: ${name}`, !lost.length, lost.join('\n'));
  }
  await visit(page, SITE);
  const site = await tab(/example\.com/);
  const login = await site?.ev("document.cookie + ' ' + localStorage.k");
  check('kept: login', login === 'login=yes v', login);
  const { userData } = await shell(page, 'appInfo()');
  const old = path.join(path.dirname(userData), 'moja-przegladarka', 'Local State');
  check(
    'one profile, in its folder',
    /vio-browser$/.test(userData) && !fs.existsSync(old),
    userData,
  );
  const names = fs.readdirSync(userData).filter((f) => /^djxxr-.*\.json$/.test(f));
  check('files have their plain names', !names.length, names.join());
  check('ad blocking ready', (await shell(page, 'adblockStatus()')).ready === true);
  const lists = (await shell(page, 'adblockUpdateLists()')).init;
  check(
    'ad blocking builds its lists',
    lists.ok && lists.fromCache === false,
    JSON.stringify(lists),
  );
  check('password strength works', (await shell(page, "passwordsStrength('abc')")).score === 0);
  // The translator lives in a process of its own and gets its language from the network.
  const id = await page.ev(
    "[...document.querySelectorAll('webview')].find((w) => /example\\.com/.test(w.getURL())).getWebContentsId()",
  );
  const words = 'document.body.innerText';
  const original = await site.ev(words);
  const started = await shell(page, `translateStart(${id}, { from: 'en', to: 'pl' })`);
  let translated = original;
  for (let i = 0; i < 60 && translated.includes('This domain'); i++) {
    await cdp.sleep(500);
    translated = await site.ev(words);
  }
  check(
    'translates a page',
    original.includes('This domain') &&
      !translated.includes('This domain') &&
      /domen/i.test(translated),
    JSON.stringify([started, translated.slice(0, 200)]),
  );
  await shell(page, `translateStop(${id})`);
  check('the original comes back', (await site.ev(words)) === original);
  const picture = await shell(page, `pageShotTake(${id}, true)`);
  check(
    'takes a picture of a page',
    picture?.ok !== false && Boolean(picture),
    Object.keys(picture || {}),
  );
  // The code that runs before a page is a file of its own in the package.
  const state = await site.ev(
    "navigator.permissions.query({ name: 'camera' }).then((s) => Notification.permission + ' ' + s.state)",
  );
  check('pages hear that nothing was decided yet', state === 'default prompt', state);
  if (windows) await startsWithSystem(page);
  if (windows) await pageKeysFirst(page, site);
  if (windows) await shareScreen(page);
  await shot(page, 'window');
  check('no errors in the interface', app.errors.length === 0, app.errors.join('\n'));
  await stop(app);

  // The program must not double as a plain Node: that would let malware act under its name.
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const node = spawn(
    bin,
    ['-e', "console.log('AS'+'NODE')", ...(windows ? [] : ['--no-sandbox'])],
    { env },
  );
  let out = '';
  node.stdout.on('data', (d) => (out += d));
  await cdp.sleep(6000);
  check('does not run as Node', !out.includes('ASNODE'));
  if (windows) {
    try {
      execFileSync('taskkill', ['/pid', String(node.pid), '/t', '/f'], { stdio: 'ignore' });
    } catch {}
  } else node.kill('SIGKILL');
}

(stage === 'fill' ? fill() : verify()).then(
  () => {
    console.log(failed ? `${failed} failed` : 'all good');
    process.exit(failed ? 1 : 0);
  },
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
