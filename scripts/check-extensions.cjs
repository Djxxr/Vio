'use strict';

// Installs popular extensions from the Web Store in a packaged Vio and lists what each one misses.
// For throwaway profiles only.
//   node scripts/check-extensions.cjs <vio> <folder for the report> [id…]
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cdp = require('./bench/cdp.cjs');

const POPULAR = {
  Bitwarden: 'nngceckbapebfimnlniiiahkandclblb',
  'Dark Reader': 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
  Tampermonkey: 'dhdgffkkebhmkfjojejmpbldmpobfkfo',
  Violentmonkey: 'jinjaccalgkegednnccohejagnlnfdag',
  SponsorBlock: 'mnjggcdmjocbbbhaepdhchncahnbgone',
  'Return YouTube Dislike': 'gebbhagfogifgggkldgodflihgfeippi',
  'Enhancer for YouTube': 'ponfpcnoihfmfllpaingbgckeeldkhle',
  Stylus: 'clngdbkpkpeebahjckkjfobafhncgmne',
  'uBlock Origin Lite': 'ddkjiahejlhfcafbddmgiahcphecmpfh',
  'Privacy Badger': 'pkehgijcmpdhfbdbbnkijodmdjhbjlgp',
  Grammarly: 'kbfnbcaeplbcioakkpcpgfkobkghlhen',
  LanguageTool: 'oldceeleldhonbafppcapldpdifcinji',
  'Google Translate': 'aapbdbdomjkkjkaonfhkkikfgjllcleb',
  'React Developer Tools': 'fmkadmapgofadopljbjfkapdkoienihi',
  GoFullPage: 'fdpohaocaechififmbbbbbknoalclacl',
  OneTab: 'chphlpgkkbolifaimnlloiipkdnihall',
  Vimium: 'dbepggeogbaibhgnhhndojpepiihcmeb',
  KeePassXC: 'oboonakemofpalcgghocfoadofidjkkk',
  'Volume Master': 'jghecgabfgfdldnmbfkhmffcabddioke',
  BetterTTV: 'ajopnjidmegmdimjlfnijceegpefgped',
  Sider: 'difoiogjjojoaoomphldepapgpbgkhkb',
  FastStream: 'kkeakohpadmbldjaiggikmnldlfkdfog',
  Claude: 'fcoeoabgfenejglbffodgkkbkcdhcgfn',
};

const [bin, out, ...ids] = process.argv.slice(2);
const chosen = Object.entries(POPULAR).filter(([, id]) => !ids.length || ids.includes(id));
let nextPort = 9600 + (process.pid % 200);
const windows = process.platform === 'win32';
const userData = path.join(
  windows
    ? process.env.APPDATA
    : process.env.XDG_CONFIG_HOME || path.join(process.env.HOME, '.config'),
  'vio-browser',
);

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(m?js|html)$/.test(e.name)) yield p;
  }
}

/** Names like "tabs.captureVisibleTab" that the code of the extension mentions. */
function mentioned(dir) {
  const found = new Set();
  for (const f of files(dir)) {
    const code = fs.readFileSync(f, 'utf8');
    for (const m of code.matchAll(/\b(?:chrome|browser)\??\.([a-z]\w+)\??\.([a-zA-Z]\w+)/g))
      found.add(`${m[1]}.${m[2]}`);
  }
  return [...found].sort();
}

function folderOf(id) {
  const stack = [userData];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = path.join(dir, e.name);
      if (e.name === id && fs.existsSync(path.join(p, 'manifest.json'))) return p;
      if (dir.split(path.sep).length - userData.split(path.sep).length < 3) stack.push(p);
    }
  }
  return null;
}

/** Attaching late is fine: Chromium repeats the errors a page or a worker has already had. */
async function watch(target, errors, label, print) {
  const page = await cdp.attach(target);
  page.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.add(`${label}: ${(d.exception?.description || d.text).split('\n')[0].slice(0, 200)}`);
    }
    if (m.method !== 'Runtime.consoleAPICalled') return;
    const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (print) print(`  ${label}:`, text.slice(0, 300));
    if (m.params.type === 'error') {
      errors.add(`${label}: ${String(text).split('\n')[0].slice(0, 200)}`);
    }
  });
  await page.send('Runtime.enable');
  return page;
}

/** Runs in the worker of an extension that may use tabs: do they behave like in Chrome? */
const TABS_LIKE_CHROME = `(async () => {
  const wrong = [];
  const is = (name, good) => good || wrong.push(name);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const events = [];
  for (const k of ['onUpdated', 'onRemoved']) chrome.tabs[k].addListener((...a) => events.push([k, ...a]));
  const ask = (q) => chrome.tabs.query(q);
  const made = await chrome.tabs.create({ url: 'https://example.com/', index: 0, active: false });
  is('create tells the place', made.index === 0);
  await wait(3000);
  const first = (await ask({ index: 0 }))[0];
  is('a tab opens where it was asked for', first?.id === made.id);
  is('one front tab', (await ask({ active: true, currentWindow: true })).length === 1);
  is('front tab is highlighted', (await ask({ highlighted: true, currentWindow: true })).length === 1);
  const start = events.find((e) => e[0] === 'onUpdated' && e[1] === made.id && e[2].status === 'loading');
  is('loading comes with the address', start?.[2].url === 'https://example.com/');
  is('pin', (await chrome.tabs.update(made.id, { pinned: true })).pinned);
  await wait(500);
  is('pinned ones', (await ask({ pinned: true })).map((t) => t.id).join() === String(made.id));
  const windows = await chrome.windows.getAll({ populate: true });
  is('windows know their tabs', windows[0].tabs.length === (await ask({})).length);
  const other = await chrome.windows.create({ url: 'https://example.com/?2' });
  is('a new window comes with its tab', other.tabs?.length === 1);
  is('every window has a front tab', (await ask({ active: true })).length === 2);
  await chrome.windows.remove(other.id);
  await chrome.tabs.remove(made.id);
  await wait(800);
  is('removed once', events.filter((e) => e[0] === 'onRemoved' && e[1] === made.id).length === 1);
  is('a missing tab is an error', await chrome.tabs.get(made.id).then(() => false, () => true));
  return wrong.length ? 'WRONG: ' + wrong.join(', ') : 'as in Chrome';
})()`;

const goTo = (app, url) =>
  app.ev(`(() => {
    const box = document.getElementById('omnibox-input');
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${JSON.stringify(url)});
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);

/** Installs a user script the way a person does, and looks whether it ran. */
async function runUserScript(name, port, app, targets) {
  const script = fs.readFileSync(path.join(__dirname, 'fixtures', 'test.user.js'));
  const server = require('node:http')
    .createServer((_req, res) => {
      res.setHeader('content-type', 'text/javascript');
      res.end(script);
    })
    .listen(0);
  try {
    // Tampermonkey takes scripts only from the sites it knows.
    const from = /Tamper/.test(name)
      ? 'https://raw.githubusercontent.com/Djxxr/Vio/main/scripts/fixtures/test.user.js'
      : `http://localhost:${server.address().port}/test.user.js`;
    await goTo(app, from);
    await cdp.sleep(6000);
    const pages = (await targets()).filter((t) => /ask|confirm|install/.test(t.url));
    const seen = [];
    const where = (await cdp.targets(port)).map((t) => t.url.slice(0, 110)).join(' ');
    const inPage = async (t, code) => {
      const page = await cdp.attach(t);
      return page.ev(code);
    };
    for (const t of pages) {
      const click = `(async () => {
        const buttons = [...document.querySelectorAll('button, input[type=button], .button')];
        const go = buttons.find((b) => /^\\W*(install|confirm)/i.test(b.innerText || b.value || ''));
        setTimeout(() => go?.click(), 100);
        return go ? 'install clicked' : 'no button: ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400);
      })()`;
      const found = await Promise.race([
        inPage(t, click).catch(String),
        cdp.sleep(8000).then(() => 'no answer'),
      ]);
      seen.push(`${t.url.split('/').slice(3).join('/').slice(0, 60)}: ${found}`);
      await cdp.sleep(3000);
    }
    await goTo(app, 'https://example.com/');
    await cdp.sleep(5000);
    const web = (await cdp.targets(port)).find((t) => /^https:\/\/example\.com/.test(t.url));
    if (!/ran 42/.test(web?.title)) {
      const sw = (await targets()).find((t) => t.type === 'service_worker');
      seen.push(
        await inPage(
          sw,
          `Promise.all([chrome.userScripts.getScripts(), chrome.userScripts.getWorldConfigurations()]).then(([s, w]) =>
            JSON.stringify([s.map((x) => ({ ...x, js: x.js.map((j) => (j.code || j.file).length) })), w]).slice(0, 1500))`,
        ),
      );
      const first = pages[0] && (await targets()).find((t) => t.id === pages[0].id);
      if (first)
        seen.push(await inPage(first, 'document.body.innerText.slice(0, 600)').catch(String));
      const view = await cdp.attach(web);
      const worlds = [];
      view.on((m) => {
        if (m.method === 'Runtime.executionContextCreated') worlds.push(m.params.context);
        if (/exceptionThrown|consoleAPICalled|entryAdded/.test(m.method)) {
          const e = m.params.exceptionDetails?.exception;
          seen.push(`page log: ${e ? JSON.stringify(e) : JSON.stringify(m.params).slice(0, 200)}`);
        }
      });
      await view.send('Runtime.enable');
      await view.send('Log.enable');
      worlds.length = 0;
      await view.ev('location.reload()').catch(String);
      await cdp.sleep(4000);
      for (const c of worlds) {
        const asked = await view.send('Runtime.evaluate', {
          contextId: c.id,
          awaitPromise: true,
          returnByValue: true,
          expression: `(async () => typeof chrome === 'undefined' || !chrome.runtime?.sendMessage ? 'plain' :
            JSON.stringify(await new Promise((r) => { chrome.runtime.sendMessage({ cmd: 'GetInjected', data: {}, url: location.href }, r); setTimeout(r, 3000, 'silent'); })).slice(0, 1500))()`,
        });
        seen.push(`world ${c.name}: ${JSON.stringify(asked.result?.result?.value ?? asked)}`);
      }
      await cdp.sleep(5000);
      const again = (await cdp.targets(port)).find((t) => t.id === web.id);
      seen.push(`after reload: ${again?.title}`);
    }
    return `${web?.title} [${seen.join(' | ') || `no install page: ${where}`}]`;
  } finally {
    server.close();
  }
}

/** What Claude tells the page of claude.ai inside its panel. Without an answer the panel does not start. */
async function askClaudePanel(port, id, panel, say) {
  await panel.ev(`(() => {
    const f = document.createElement('iframe');
    f.src = 'https://claude.ai/cic/new?surface=cic_sidepanel';
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:9';
    document.body.append(f);
  })()`);
  await cdp.sleep(12_000);
  const all = await cdp.targets(port);
  const frame = all.find((t) => t.type === 'iframe' && t.url.startsWith('https://claude.ai/'));
  if (!frame)
    return say(`no frame: ${all.map((t) => `${t.type} ${t.url.slice(0, 60)}`).join(' | ')}`);
  const page = await cdp.attach(frame);
  say('frame:', await page.ev("location.href + ' ' + document.body.innerText.slice(0, 300)"));
  // FIND looks through the scripts of the page too.
  const texts = (process.env.FIND || '').split('|').filter(Boolean);
  const found = await page.ev(`(async () => {
    const out = [];
    const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /\\.js/.test(u));
    for (const u of urls) {
      const code = await fetch(u).then((r) => r.text()).catch(() => '');
      for (const text of ${JSON.stringify(texts)})
        for (let i = code.indexOf(text), n = 0; i >= 0 && n < 4; i = code.indexOf(text, i + 1), n++)
          out.push(u.split('/').pop() + ': ' + code.slice(Math.max(0, i - 900), i + 600).replace(/\\s+/g, ' '));
    }
    return [urls.length + ' scripts', ...out].join('\\n');
  })()`);
  for (const line of String(found).split('\n')) say('  page', line);
  const ask = () =>
    page.ev(`(async () => {
      const from = performance.now();
      const answer = await Promise.race([
        (async () => typeof chrome === 'undefined' || !chrome.runtime ? 'no chrome.runtime' :
          new Promise((r) => chrome.runtime.sendMessage('${id}', { type: 'get_sidepanel_host_info' }, (a) =>
            r(JSON.stringify(a ?? chrome.runtime.lastError?.message ?? null)))))(),
        new Promise((r) => setTimeout(r, 15000, 'silent')),
      ]);
      return Math.round(performance.now() - from) + ' ms ' + answer.slice(0, 300);
    })()`);
  say('tells its panel:', await ask());
  // The page gives up after 2.5 s, also when the worker has to start first.
  for (let i = 0; i < 4; i++) {
    const worker = (await cdp.targets(port)).find((t) => t.type === 'service_worker');
    if (worker) await fetch(`http://127.0.0.1:${port}/json/close/${worker.id}`).catch(() => {});
    await cdp.sleep(50);
    const cold = !(await cdp.targets(port)).some((t) => t.type === 'service_worker');
    say(cold ? 'with a cold worker:' : 'with a worker:', (await ask()).slice(0, 40));
    await cdp.sleep(3000);
  }
}

/** One extension in a fresh Vio, so that none can spoil the test of the next. */
async function test(name, id, lines) {
  fs.rmSync(userData, { recursive: true, force: true });
  const port = nextPort++;
  const flags = [`--remote-debugging-port=${port}`, '--remote-allow-origins=*', '--enable-logging'];
  const child = spawn(bin, flags, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
  const say = (...parts) => lines.push(parts.join(' '));
  try {
    const app = await cdp.attach(await cdp.find(port, /index\.html/, 40_000));
    await cdp.sleep(3000);
    await app.ev("document.querySelector('.onb-skip')?.click()");
    await cdp.sleep(1000);
    // Extensions work on the page in front, so there must be one.
    await goTo(app, 'https://en.wikipedia.org/wiki/Web_browser');
    await cdp.sleep(6000);
    const shell = async (call) =>
      JSON.parse(await app.ev(`(async()=>JSON.stringify(await window.shell.${call}))()`));
    const errors = new Set();
    const targets = async () =>
      (await cdp.targets(port)).filter((t) => t.url.startsWith(`chrome-extension://${id}/`));

    const r = await shell(`extensionsInstallStore('${id}')`);
    if (!r.ok) {
      say('NOT INSTALLED', r.error);
      return;
    }
    await cdp.sleep(5000);
    // Content scripts come with the next page, as in Chrome.
    await goTo(app, 'https://en.wikipedia.org/wiki/Poland');
    await cdp.sleep(6000);
    const dir = folderOf(id);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    say(manifest.version, `mv${manifest.manifest_version}`);
    say('wants:', JSON.stringify({ ...manifest, icons: undefined, key: undefined }).slice(0, 4000));
    say('uses:', mentioned(dir).join(' '));
    // To see how an extension came to what it says: FIND="text|another" prints its code around them.
    // What starts with = is run in its worker instead, after the click that did nothing.
    const looked = (process.env.FIND || '').split('|').filter(Boolean);
    for (const text of looked.filter((x) => !x.startsWith('='))) {
      for (const f of files(dir)) {
        const code = fs.readFileSync(f, 'utf8');
        for (let i = code.indexOf(text), n = 0; i >= 0 && n < 6; i = code.indexOf(text, i + 1), n++)
          say(
            `  ${path.basename(f)}:`,
            code.slice(Math.max(0, i - 700), i + 500).replace(/\s+/g, ' '),
          );
      }
    }
    const worker = (await targets()).find(
      (t) => t.type === 'service_worker' || t.type === 'background_page',
    );
    if (worker) {
      const w = await watch(worker, errors, 'background');
      await cdp.sleep(500);
      const missing = await w.ev(
        `JSON.stringify(${JSON.stringify(mentioned(dir))}.filter((n)=>{const [a,b]=n.split('.');try{return !(b in (chrome[a]||{}))}catch{return true}}))`,
      );
      say('needs, not there:', missing);
      if (name === 'OneTab') {
        say('tabs and windows:', await w.ev(TABS_LIKE_CHROME).catch(String));
        // The start page is in front now, and not the page behind it.
        await app.ev("document.querySelector('.tab-add').click()");
        await cdp.sleep(800);
        const front = 'chrome.tabs.query({ active: true, currentWindow: true })';
        say('on the start page:', await w.ev(`${front}.then((t) => t.map((x) => x.url).join())`));
        await app.ev("document.querySelector('.tab.active .tab-x').click()");
        await cdp.sleep(800);
      }
      w.close();
    } else if (manifest.background) {
      say('BACKGROUND NOT RUNNING');
      for (const l of log
        .split('\n')
        .filter((x) => x.includes(id) || /worker/i.test(x))
        .slice(0, 15))
        say('  log', l.slice(0, 500));
    } else say('no background');

    const action = manifest.action || manifest.browser_action;
    if (action?.default_popup) {
      const before = new Set((await cdp.targets(port)).map((t) => t.id));
      const opened = await shell(`extensionsOpenAction('${id}', {})`).catch(String);
      await cdp.sleep(3500);
      const now = (await targets()).filter((x) => !before.has(x.id));
      const t =
        now.find((x) => x.url.includes(action.default_popup.replace(/^[./]+/, ''))) || now[0];
      if (t) {
        const p = await watch(t, errors, 'popup');
        await cdp.sleep(500);
        say(
          'popup:',
          await p.ev(
            "innerWidth+'x'+innerHeight+' '+document.body.innerText.trim().replace(/\\s+/g,' ').slice(0,120)",
          ),
        );
        if (name === 'Volume Master') {
          say(
            'page:',
            await p.ev("innerWidth+' '+document.documentElement.outerHTML.slice(0,900)"),
          );
          say(
            'slider:',
            await p.ev(`(async () => {
              const s = document.querySelector('input[type=range]');
              if (!s) return 'none';
              s.value = 200;
              s.dispatchEvent(new Event('input', { bubbles: true }));
              s.dispatchEvent(new Event('change', { bubbles: true }));
              await new Promise((r) => setTimeout(r, 4000));
              return document.body.innerText.trim().slice(0, 200);
            })()`),
          );
          say(
            'targets:',
            (await cdp.targets(port)).map((x) => `${x.type} ${x.url.slice(0, 80)}`).join(' | '),
          );
        }
        // A popup may take a page picture, which needs a moment.
        const shot = await Promise.race([
          p.send('Page.captureScreenshot', { format: 'png' }),
          cdp.sleep(5000).then(() => ({})),
        ]);
        if (shot.result?.data) {
          fs.writeFileSync(path.join(out, `${id}.png`), Buffer.from(shot.result.data, 'base64'));
        }
      } else {
        const all = await cdp.targets(port);
        const born = all.filter((x) => !before.has(x.id));
        say('POPUP DID NOT OPEN', JSON.stringify(opened), born.map((x) => x.url).join(' | '));
        say('open now:', all.map((x) => `${x.type} ${x.url.slice(0, 90)}`).join(' | '));
        const bg = all.find((x) => x.type === 'service_worker' && x.url.includes(id));
        if (bg) {
          const w = await watch(bg, errors, 'after the click', say);
          await w.ev(`(() => {
            (chrome.action || chrome.browserAction).onClicked.addListener((t) => console.log('clicked', JSON.stringify(t)));
            addEventListener('unhandledrejection', (e) => console.log('broke', e.reason?.stack || e.reason));
          })()`);
          await shell(`extensionsOpenAction('${id}', {})`).catch(String);
          await cdp.sleep(4000);
          for (const text of looked.filter((x) => x.startsWith('='))) {
            const late = new Promise((go) => setTimeout(go, 6000, 'no answer'));
            say(text, String(await Promise.race([w.ev(text.slice(1)).catch(String), late])));
          }
          say('its popup:', JSON.stringify(await w.ev('chrome.action.getPopup({})').catch(String)));
          say('after another click:', (await cdp.targets(port)).map((x) => x.url).join(' | '));
          w.close();
        }
      }
    } else if (action) {
      const count = async () =>
        (await cdp.targets(port)).map((t) => `${t.type} ${t.url.slice(0, 90)}`);
      const before = await count();
      const opened = await shell(`extensionsOpenAction('${id}', {})`).catch(String);
      await cdp.sleep(3500);
      const fresh = (await count()).filter((x) => !before.includes(x));
      say('button without a popup:', JSON.stringify(opened), 'opened:', fresh.join(' | ') || '-');
      for (const t of (await targets()).filter((x) => x.type !== 'service_worker')) {
        const p = await watch(t, errors, 'page');
        await cdp.sleep(1500);
        const text =
          "location.pathname+location.search+' '+document.body.innerText.trim().replace(/\\s+/g,' ').slice(0,300)";
        say('page:', await p.ev(text).catch(String));
        if (name === 'Claude' && /sidepanel/.test(t.url))
          await askClaudePanel(port, id, p, say).catch((err) => say('panel:', err));
      }
      const shot = await app.send('Page.captureScreenshot', { format: 'png' });
      if (shot.result?.data)
        fs.writeFileSync(path.join(out, `${id}.png`), Buffer.from(shot.result.data, 'base64'));
    } else say('no button');
    if (/monkey/.test(name)) say('user script:', await runUserScript(name, port, app, targets));
    for (const e of [...errors].slice(0, 8)) say('  !', e);
  } finally {
    try {
      if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
      else process.kill(-child.pid, 'SIGKILL');
    } catch {}
    await cdp.sleep(500);
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, id] of chosen) {
    const lines = [];
    const limit = cdp.sleep(240_000).then(() => lines.push('TOOK TOO LONG'));
    await Promise.race([
      limit,
      test(name, id, lines).catch((err) => lines.push(`TEST FAILED ${err.message}`)),
    ]);
    console.log(`\n## ${name}\n${lines.join('\n')}`);
  }
  // A long report goes out in parts.
  process.stdout.write('', () => process.exit(0));
})();
