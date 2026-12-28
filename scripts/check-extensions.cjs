'use strict';

// Installs popular extensions from the Web Store in a packaged Vio and lists what each one misses.
// For throwaway profiles only.
//   node scripts/check-extensions.cjs <vio> <folder for the report> [id…]
const { spawn } = require('node:child_process');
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
  ClearURLs: 'lckanjgmijmafbedllaakclkaicjfmnk',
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
};

const [bin, out, ...ids] = process.argv.slice(2);
const chosen = Object.entries(POPULAR).filter(([, id]) => !ids.length || ids.includes(id));
const port = 9600 + (process.pid % 200);
const userData = path.join(
  process.env.XDG_CONFIG_HOME || path.join(process.env.HOME, '.config'),
  'moja-przegladarka',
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
async function watch(target, errors, label) {
  const page = await cdp.attach(target);
  page.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.add(`${label}: ${(d.exception?.description || d.text).split('\n')[0].slice(0, 200)}`);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      errors.add(`${label}: ${String(text).split('\n')[0].slice(0, 200)}`);
    }
  });
  await page.send('Runtime.enable');
  return page;
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const child = spawn(
    bin,
    [`--remote-debugging-port=${port}`, '--remote-allow-origins=*', '--no-sandbox'],
    {
      stdio: 'ignore',
      detached: true,
    },
  );
  const app = await cdp.attach(await cdp.find(port, /index\.html/, 40_000));
  await cdp.sleep(4000);
  await app.ev("document.querySelector('.onb-skip')?.click()");
  await cdp.sleep(1000);
  const shell = async (call) =>
    JSON.parse(await app.ev(`(async()=>JSON.stringify(await window.shell.${call}))()`));

  for (const [name, id] of chosen) {
    const errors = new Set();
    let r;
    try {
      r = await shell(`extensionsInstallStore('${id}')`);
    } catch (err) {
      r = { ok: false, error: String(err) };
    }
    if (!r.ok) {
      console.log(`\n## ${name}: NOT INSTALLED ${r.error}`);
      continue;
    }
    await cdp.sleep(5000);
    const manifest = JSON.parse(fs.readFileSync(path.join(folderOf(id), 'manifest.json'), 'utf8'));
    const own = (await cdp.targets(port)).filter((t) =>
      t.url.startsWith(`chrome-extension://${id}/`),
    );
    const worker = own.find(
      (t) => t.type === 'service_worker' || /background/.test(t.type + t.url),
    );
    let missing = 'no background to ask';
    if (worker) {
      const w = await watch(worker, errors, 'background');
      await cdp.sleep(500);
      const names = JSON.stringify(mentioned(folderOf(id)));
      const answer = await w.ev(
        `JSON.stringify(${names}.filter((n)=>{const [a,b]=n.split('.');try{return !(b in (chrome[a]||{}))}catch{return true}}))`,
      );
      missing = answer;
      w.close();
    }
    let popup =
      manifest.action || manifest.browser_action ? 'no popup in the manifest' : 'no button';
    if ((manifest.action || manifest.browser_action)?.default_popup) {
      const before = new Set((await cdp.targets(port)).map((t) => t.id));
      const opened = await shell(`extensionsOpenAction('${id}', {})`).catch(String);
      await cdp.sleep(3500);
      const t = (await cdp.targets(port)).find(
        (x) => !before.has(x.id) && x.url.startsWith(`chrome-extension://${id}/`),
      );
      if (t) {
        const p = await watch(t, errors, 'popup');
        await cdp.sleep(500);
        popup = await p.ev(
          "innerWidth+'x'+innerHeight+' '+document.body.innerText.trim().replace(/\\s+/g,' ').slice(0,120)",
        );
        const shot = await p.send('Page.captureScreenshot', { format: 'png' });
        if (shot.result?.data)
          fs.writeFileSync(path.join(out, `${id}.png`), Buffer.from(shot.result.data, 'base64'));
        await p.ev('window.close()');
        p.close();
      } else popup = `DID NOT OPEN ${JSON.stringify(opened)}`;
    }
    console.log(`\n## ${name} ${manifest.version} mv${manifest.manifest_version}`);
    console.log('background:', worker ? worker.type : 'NONE', '| popup:', popup);
    console.log('needs, not there:', missing);
    console.log('permissions:', (manifest.permissions || []).join(' '));
    for (const e of [...errors].slice(0, 8)) console.log('  !', e);
    await shell(`extensionsRemove('${id}')`).catch(() => {});
    await cdp.sleep(800);
  }
  process.kill(-child.pid, 'SIGKILL');
  process.exit(0);
})();
