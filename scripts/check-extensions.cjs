'use strict';
const { spawn } = require('node:child_process');
const cdp = require('./bench/cdp.cjs');
const [bin] = process.argv.slice(2);
(async () => {
  for (const u of ['https://static.xx.fbcdn.net/rsrc.php/yO/r/qa11ER6rke_.ico']) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', accept: 'text/html,image/*' } });
      const b = Buffer.from(await r.arrayBuffer());
      const html = /html/.test(r.headers.get('content-type'));
      console.log('ICON', u, r.status, r.url, r.headers.get('content-type'), b.length, html ? (b.toString().match(/<link[^>]*icon[^>]*>/gi) || []).join(' ').slice(0, 900) : 'B64 ' + b.toString('base64').slice(0, 9000));
    } catch (e) { console.log('ICON', u, String(e)); }
  }
  const port = 9612;
  const child = spawn(bin, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], { stdio: 'ignore' });
  let app = await cdp.attach(await cdp.find(port, /index\.html/, 40000));
  await cdp.sleep(4000);
  await app.ev("document.querySelector('.onb-skip')?.click()");
  await app.ev("(()=>{const k=Object.keys(localStorage).find(k=>/moja-przegladarka/.test(k));const s=JSON.parse(localStorage[k]);Object.assign(s.state.settings,{theme:'graphite',themeFollowSystem:false});localStorage[k]=JSON.stringify(s);setTimeout(()=>location.reload(),50)})()");
  await cdp.sleep(6000);
  app = await cdp.attach(await cdp.find(port, /index\.html/, 40000));
  const go = (url) => app.ev(`(() => { const box = document.getElementById('omnibox-input'); box.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${JSON.stringify(url)}); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  for (const [i, url] of ['https://www.google.com/search?q=kot&hl=pl', 'https://www.google.com/search?q=pies&hl=pl', 'https://www.google.com/', 'https://www.google.com/search?q=ryba&hl=pl'].entries()) {
    await go(url);
    await cdp.sleep(7000);
    const all = await cdp.targets(port);
    const t = all.find((x) => /google|consent/.test(x.url) && x.type !== 'service_worker');
    if (!t) { console.log('GO', i, 'no page', all.map((x) => x.type + ' ' + x.url.slice(0, 80)).join(' | ')); continue; }
    const p = await cdp.attach(t);
    console.log('GO', i, await p.ev("JSON.stringify({u:location.href.slice(0,120),t:document.title,dark:matchMedia('(prefers-color-scheme: dark)').matches,html:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,cs:document.querySelector('meta[name=color-scheme]')?.content,csc:getComputedStyle(document.documentElement).colorScheme,txt:document.body.innerText.slice(0,120)})"));
  }
  for (const u of ['https://www.messenger.com/', 'https://www.facebook.com/messages/']) {
    await go(u); await cdp.sleep(9000);
    const t = (await cdp.targets(port)).find((x) => /messenger|facebook/.test(x.url) && x.type !== 'service_worker');
    if (!t) { console.log('FB none'); continue; }
    const p = await cdp.attach(t);
    console.log('FB', u, await p.ev("location.href.slice(0,150)+' '+document.title+' '+[...document.querySelectorAll('link[rel*=icon]')].map(l=>l.outerHTML).join(' ')"));
  }
  child.kill('SIGKILL');
  process.exit(0);
})();
