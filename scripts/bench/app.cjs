'use strict';

// How long people wait for Vio, and how much memory it takes. Compares packaged versions in turns:
//   node scripts/bench/app.cjs <runs> <name>=<path to the program> …
// On Windows it uses the real profile folder, so run it there only on a throwaway machine.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const cdp = require('./cdp.cjs');

const windows = process.platform === 'win32';
const runs = Number(process.argv[2]);
const versions = process.argv.slice(3).map((arg) => {
  const [name, ...rest] = arg.split('=');
  return { name, bin: path.resolve(rest.join('=')), results: {} };
});
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-bench-'));
const PORT = 9800;
const SERVER = 18555;
const flags = [
  '--ignore-certificate-errors',
  `--host-resolver-rules=MAP *:443 127.0.0.1:${SERVER}`,
  '--no-proxy-server',
  '--remote-allow-origins=*',
  ...(windows ? [] : ['--no-sandbox', '--disable-gpu']),
];
const { sleep } = cdp;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

function serve() {
  const key = path.join(work, 'key.pem');
  const cert = path.join(work, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=example'].concat([
      '-keyout',
      key,
      '-out',
      cert,
    ]),
    { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
  );
  const body = '<p>lorem ipsum dolor</p>'.repeat(300);
  https
    .createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(`<!doctype html><title>${req.url}</title><h1>${req.url}</h1>${body}`);
    })
    .listen(SERVER);
}

// Each version has a profile of its own, moved into place before its turn.
const config = windows ? process.env.APPDATA : path.join(work, 'config');
const live = path.join(config, 'vio-browser');

function profileIn(version) {
  fs.mkdirSync(config, { recursive: true });
  const own = path.join(work, `profile-${version.name}`);
  if (fs.existsSync(own)) fs.renameSync(own, live);
}
const profileOut = (version) => fs.renameSync(live, path.join(work, `profile-${version.name}`));

function launch(version, { port = true, args = [] } = {}) {
  return spawn(
    version.bin,
    [...flags, ...(port ? [`--remote-debugging-port=${PORT}`] : []), ...args],
    { env: { ...process.env, XDG_CONFIG_HOME: config }, stdio: 'ignore', detached: !windows },
  );
}

const windowOf = async () => {
  const target = await cdp.find(PORT, /index\.html/, 40_000);
  if (!target) throw new Error('no window');
  return cdp.attach(target);
};

async function close(child) {
  const page = await windowOf();
  await Promise.race([page.ev('window.close()'), sleep(300)]);
  for (let i = 0; i < 80 && child.exitCode === null && child.signalCode === null; i++)
    await sleep(100);
  try {
    if (windows) execFileSync('taskkill', ['/im', 'Vio.exe', '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {}
  await sleep(windows ? 1500 : 500);
}

const LOADED = `(() => {
  const n = performance.getEntriesByType('navigation')[0];
  return n?.loadEventEnd && location.href.startsWith('https') ? performance.timeOrigin + n.loadEventEnd : null;
})()`;

async function pageLoaded(address) {
  const wanted = new RegExp(address.replace(/[./]/g, '\\$&') + '$');
  for (let i = 0; i < 60; i++) {
    const target = await cdp.find(PORT, wanted, 30_000);
    if (!target) return null;
    const page = await cdp.attach(target);
    const at = await Promise.race([page.ev(LOADED), sleep(800)]);
    page.close();
    if (typeof at === 'number') return at;
    await sleep(40);
  }
  return null;
}

const note = (version, what, value) => {
  if (Number.isFinite(value)) (version.results[what] ??= []).push(value);
};

async function firstStart(version) {
  const child = launch(version);
  const page = await windowOf();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (
      await page.ev(
        "(() => { const b = document.querySelector('.onb-skip'); b?.click(); return !!b; })()",
      )
    )
      break;
  }
  await sleep(8000); // filter lists arrive, caches are written
  await close(child);
}

async function coldStart(version, round, link) {
  const address = `start.example/r${round}`;
  const from = Date.now();
  const child = launch(version, { args: link ? [`https://${address}`] : [] });
  const loaded = await pageLoaded(address);
  await sleep(900);
  const page = await windowOf();
  const [opened, ready, paint] = JSON.parse(
    await page.ev(`JSON.stringify([0, performance.getEntriesByType('navigation')[0].domInteractive,
      performance.getEntriesByName('first-contentful-paint')[0].startTime].map((t) => performance.timeOrigin + t))`),
  );
  page.close();
  if (round > 0) {
    note(
      version,
      link ? 'start with a link, page loaded' : 'start with old tab, page loaded',
      loaded - from,
    );
    note(version, 'start, window begins to load', opened - from);
    note(version, 'start, window has its document', ready - from);
    note(version, 'start, window has content', paint - from);
  }
  await sleep(1300);
  await close(child);
}

function memory(version) {
  if (windows) {
    const script =
      "(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -like 'Vio*' } | Measure-Object WorkingSetPrivate -Sum).Sum";
    return (
      Number(execFileSync('powershell', ['-NoProfile', '-Command', script]).toString()) / 2 ** 20
    );
  }
  let sum = 0;
  for (const pid of fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try {
      if (!fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').startsWith(version.bin)) continue;
      const rollup = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
      sum += Number(/^Pss:\s+(\d+)/m.exec(rollup)[1]) / 1024;
    } catch {}
  }
  return sum;
}

// A real click, and the time until the picture after it is on the screen.
const HANDLING = `(async () => {
  const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const click = (el) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      el.dispatchEvent(new (type[0] === 'p' ? PointerEvent : MouseEvent)(type, { bubbles: true, button: 0 }));
  };
  const time = async (act) => { const from = performance.now(); act(); await drawn(); return performance.now() - from; };
  const tabs = () => [...document.querySelectorAll('.tab')];
  const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  const changes = [];
  const pages = tabs().length;
  for (let i = 0; i < 40; i++) { changes.push(await time(() => click(tabs()[(i * 3) % pages]))); await wait(120); }
  const opened = [];
  for (let i = 0; i < 12; i++) { opened.push(await time(() => document.querySelector('.tab-add').click())); await wait(250); }
  return JSON.stringify({ change: middle(changes), open: middle(opened) });
})()`;

async function dayOfUse(version) {
  const child = launch(version);
  const page = await windowOf();
  await sleep(12_000);
  note(version, 'memory, start page', memory(version));
  const opening = [];
  for (let i = 1; i <= 30; i++) {
    const from = Date.now();
    launch(version, { port: false, args: [`https://site${i}.example/p${i}`] });
    opening.push((await pageLoaded(`site${i}.example/p${i}`)) - from);
    await sleep(600);
    if (i === 10) {
      await sleep(8000);
      note(version, 'memory, 10 tabs', memory(version));
      const handling = JSON.parse(await page.ev(HANDLING));
      note(version, 'change tab', handling.change);
      note(version, 'open a new tab', handling.open);
    }
  }
  await sleep(8000);
  note(version, 'memory, 30 tabs', memory(version));
  note(version, 'link while Vio runs, page loaded', median(opening));
  page.close();
  await close(child);
  // The next cold start should bring back one tab, not thirty.
  fs.rmSync(path.join(live, 'Local Storage'), { recursive: true, force: true });
}

async function main() {
  serve();
  for (const version of versions) {
    profileIn(version);
    await firstStart(version);
    profileOut(version);
  }
  for (let round = 0; round <= runs; round++)
    for (const version of versions) {
      profileIn(version);
      await coldStart(version, round, true);
      await coldStart(version, round, false);
      profileOut(version);
    }
  for (let round = 0; round < Math.ceil(runs / 4); round++)
    for (const version of round % 2 ? [...versions].reverse() : versions) {
      profileIn(version);
      await dayOfUse(version);
      fs.rmSync(live, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      await firstStart(version);
      profileOut(version);
    }
  for (const what of Object.keys(versions[0].results)) {
    const cells = versions.map(({ name, results }) => {
      const list = results[what] ?? [NaN];
      const [low, high] = [Math.min(...list), Math.max(...list)].map(Math.round);
      return `${name} ${Math.round(median(list))} (${low}-${high})`.padEnd(26);
    });
    console.log(what.padEnd(36), cells.join(' '));
  }
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
