'use strict';

// Opens popular sites in a packaged Vio, with the protection on and off, and tells what each one looks like:
// how much of it there is, what was blocked, and whether reading mode gets the text of an article.
// Nobody signs in, no form is filled. For throwaway profiles only.
//   node scripts/check-sites.cjs <vio> <folder for the report> [host…]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cdp = require('./bench/cdp.cjs');

/** `article`: a part of the address that the pages with an article have. */
const SITES = [
  ['https://www.onet.pl/', /wiadomosci\.onet\.pl\/.+\/.+/],
  ['https://www.wp.pl/', /wiadomosci\.wp\.pl\/.+\d{6,}/],
  ['https://www.interia.pl/', /wydarzenia\.interia\.pl\/.+nId/],
  ['https://www.gazeta.pl/', /,\d{6,}/],
  ['https://tvn24.pl/', /tvn24\.pl\/.+-(st|ls)\d+/],
  ['https://www.rmf24.pl/', /news-/],
  ['https://www.polsatnews.pl/', /\/wiadomosc\//],
  ['https://www.money.pl/', /\/.+\d{6,}a\.html/],
  ['https://www.bankier.pl/', /\/wiadomosc\//],
  ['https://spidersweb.pl/', /\/20\d\d\/\d\d\//],
  ['https://antyweb.pl/', /antyweb\.pl\/[a-z0-9-]{20,}/],
  ['https://www.filmweb.pl/', /\/news\//],
  ['https://www.otomoto.pl/'],
  ['https://www.olx.pl/'],
  ['https://allegro.pl/'],
  ['https://www.ceneo.pl/'],
  ['https://www.x-kom.pl/'],
  ['https://www.mediaexpert.pl/'],
  ['https://www.empik.com/'],
  ['https://www.zalando.pl/'],
  ['https://www.pyszne.pl/'],
  ['https://www.dominos.pl/'],
  ['https://jakdojade.pl/'],
  ['https://www.meteo.pl/'],
  ['https://www.intercity.pl/pl/'],
  ['https://www.gov.pl/', /\/web\/.+\/.+/],
  ['https://pl.wikipedia.org/wiki/Legnica', /^https:\/\/pl\.wikipedia\.org\/wiki\/Legnica$/],
  ['https://en.wikipedia.org/wiki/Aurora', /^https:\/\/en\.wikipedia\.org\/wiki\/Aurora$/],
  ['https://www.youtube.com/'],
  ['https://www.google.com/search?q=legnica'],
  ['https://duckduckgo.com/?q=legnica'],
  ['https://www.reddit.com/'],
  ['https://github.com/electron/electron'],
  ['https://stackoverflow.com/questions'],
  ['https://www.bbc.com/news', /\/news\/articles\//],
  ['https://www.theguardian.com/international', /\/20\d\d\/[a-z]{3}\/\d\d\//],
  ['https://edition.cnn.com/', /\/20\d\d\/\d\d\/\d\d\//],
  ['https://www.theverge.com/', /theverge\.com\/.+\/\d{5,}/],
  ['https://arstechnica.com/', /\/20\d\d\/\d\d\//],
  ['https://developer.mozilla.org/en-US/docs/Web/CSS/grid', /Web\/CSS\/grid$/],
  ['https://www.amazon.pl/'],
  ['https://www.twitch.tv/'],
  ['https://open.spotify.com/'],
  ['https://www.netflix.com/pl/'],
];

const [bin, out, ...hosts] = process.argv.slice(2);
const port = 9400 + (process.pid % 200);
fs.mkdirSync(out, { recursive: true });
const app = spawn(bin, ['--no-sandbox', `--remote-debugging-port=${port}`, 'about:blank'], {
  stdio: 'ignore',
  detached: process.platform !== 'win32',
});

const LOOK = `JSON.stringify({
  title: document.title.slice(0, 60),
  status: performance.getEntriesByType('navigation')[0]?.responseStatus,
  text: (document.body?.innerText || '').length,
  nodes: document.querySelectorAll('*').length,
  height: document.documentElement.scrollHeight,
  locked: /hidden|clip/.test(getComputedStyle(document.body || document.documentElement).overflowY),
  pictures: [...document.images].filter((i) => i.naturalWidth > 40).length,
})`;
const slow = (ms) => cdp.sleep(ms).then(() => null);

(async () => {
  const ui = await cdp.attach(await cdp.find(port, /dist\/index\.html/, 60_000));
  await cdp.sleep(6000);
  await ui.ev(`document.querySelector('.onb-skip')?.click(); 1`);
  await cdp.sleep(1000);
  await ui.ev(`(() => {
    const box = document.getElementById('omnibox-input');
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'https://example.com/');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  await cdp.sleep(6000);
  const target = (await cdp.targets(port)).find((t) => /^https:\/\/example\.com/.test(t.url));
  const page = await cdp.attach(target);
  await page.send('Page.enable');

  const visit = async (url, wait = 7000) => {
    const loaded = new Promise((r) =>
      page.on((m) => m.method === 'Page.loadEventFired' && r(true)),
    );
    const started = Date.now();
    const res = await Promise.race([page.send('Page.navigate', { url }), slow(25_000)]);
    await Promise.race([loaded, slow(25_000)]);
    const ms = Date.now() - started;
    await cdp.sleep(wait);
    const seen = JSON.parse((await Promise.race([page.ev(LOOK), slow(8000)])) || '{}');
    return { ms, error: res?.result?.errorText, ...seen };
  };
  const wc = `document.querySelector('webview[data-tab-id]:not(.hidden)')?.getWebContentsId()`;
  const blocked = () => ui.ev(`window.shell.siteInfo(${wc}).then((i) => i?.blocked ?? 0)`);
  const picture = async (name) => {
    const shot = await Promise.race([
      page.send('Page.captureScreenshot', { format: 'jpeg', quality: 55 }),
      slow(8000),
    ]);
    if (shot?.result?.data)
      fs.writeFileSync(path.join(out, `${name}.jpg`), Buffer.from(shot.result.data, 'base64'));
  };

  const rows = [];
  for (const [url, article] of SITES) {
    const host = new URL(url).hostname;
    if (hosts.length && !hosts.includes(host)) continue;
    const row = { host };
    rows.push(row);
    try {
      row.on = await visit(url);
      row.on.blocked = await blocked();
      await picture(host);
      let read = null;
      if (article) {
        const link = await page.ev(`(() => {
          const like = ${article};
          if (like.test(location.href)) return location.href;
          return [...document.links].filter((a) => like.test(a.href) && a.innerText.trim().length > 20)[0]?.href || '';
        })()`);
        if (link) {
          await visit(link, 5000);
          read = JSON.parse(
            await ui.ev(`(async () => {
              const wait = (ms) => new Promise((r) => setTimeout(r, ms));
              const button = document.querySelector('.reader-btn');
              if (!button) return JSON.stringify({ button: false });
              button.click();
              await wait(2500);
              const text = document.querySelector('.reader article');
              const found = {
                button: true,
                chars: text?.innerText.length || 0,
                title: text?.querySelector('h1')?.innerText.slice(0, 60),
                pictures: [...(text?.querySelectorAll('img') || [])].filter((i) => i.naturalWidth > 0).length,
                rubbish: /akceptuj|cookies|zaloguj|subskrybuj|subscribe now/i.exec(text?.innerText || '')?.[0],
              };
              return JSON.stringify(found);
            })()`),
          );
          read.link = link.slice(0, 110);
          if (read.button) {
            const shot = await ui.send('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
            if (shot.result?.data)
              fs.writeFileSync(
                path.join(out, `${host}-read.jpg`),
                Buffer.from(shot.result.data, 'base64'),
              );
            await ui.ev(`document.querySelector('.reader-btn')?.click(); 1`);
          }
        } else read = { link: 'none found' };
      }
      row.read = read;
      await ui.ev(`window.shell.privacyExceptionAdd(${JSON.stringify(host)})`);
      row.off = await visit(url);
      await ui.ev(`window.shell.privacyExceptionRemove(${JSON.stringify(host)})`);
    } catch (err) {
      row.failed = String(err.message || err).slice(0, 120);
    }
    const { on = {}, off = {} } = row;
    console.log(
      `## ${host} ${on.status ?? ''} ${on.error || ''} ${row.failed || ''}\n` +
        `  on:  ${on.ms} ms, text ${on.text}, nodes ${on.nodes}, height ${on.height}, pictures ${on.pictures}, blocked ${on.blocked}${on.locked ? ', LOCKED' : ''} "${on.title}"\n` +
        `  off: ${off.ms} ms, text ${off.text}, nodes ${off.nodes}, height ${off.height}, pictures ${off.pictures}${off.locked ? ', locked' : ''}` +
        (row.read ? `\n  read: ${JSON.stringify(row.read)}` : ''),
    );
  }
  fs.writeFileSync(path.join(out, 'sites.json'), JSON.stringify(rows, null, 1));
  try {
    if (process.platform === 'win32') app.kill();
    else process.kill(-app.pid, 'SIGKILL');
  } catch {}
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
