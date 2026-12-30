'use strict';

// The first start after an update: the logo with a sound, while Vio loads behind it. It stays at least
// as long as the sound and never longer than Vio needs. A click or any key skips it.

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { t: tr } = require('../lib/locale.cjs');

const LEAST = 3400;
/** When something is wrong with this window, Vio must not wait for it. */
const NO_PICTURE = 4000;

let finished = null;
let win = null;

/** True once after every update. A new profile has no version and no session yet. */
function isFirstStartAfterUpdate(dir, version) {
  const file = path.join(dir, 'last-version');
  let last = '';
  try {
    last = fs.readFileSync(file, 'utf8').trim();
  } catch {}
  if (last === version) return false;
  const known = Boolean(last) || fs.existsSync(path.join(dir, 'session.json'));
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, version);
  } catch {
    // Otherwise it would come at every start.
    return false;
  }
  return known;
}

function page(version) {
  const data = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  const logo = data(path.join(__dirname, '..', '..', 'build', 'vio-256.png'), 'image/png');
  const sound = data(path.join(__dirname, 'start.ogg'), 'audio/ogg');
  return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'">
<style>
html,body{height:100%;margin:0;overflow:hidden;background:#050507;color:#f2effa;cursor:default;user-select:none}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;font:14px 'Segoe UI Variable','Segoe UI',system-ui,sans-serif}
.orb{position:relative;width:176px;height:176px;animation:rise 1.5s cubic-bezier(.2,.7,.2,1) both,breathe 3.2s ease-in-out 3.4s infinite}
.orb img{display:block;width:100%;height:100%}
.orb i{position:absolute;inset:9%;border-radius:50%}
.moon{background:#050507;animation:pass 1.5s cubic-bezier(.7,0,.25,1) .75s both}
.ring{border:2px solid #b48cff;opacity:0;animation:ring 1.5s cubic-bezier(.1,.7,.3,1) 1.5s both}
.ring.two{border-width:1px;animation-delay:1.68s}
h1{margin:14px 0 0;font-size:34px;font-weight:650;letter-spacing:.02em;animation:up .8s cubic-bezier(.2,.7,.2,1) 1.62s both}
p{margin:4px 0 0;color:#a79fc0;animation:up .8s cubic-bezier(.2,.7,.2,1) 1.8s both}
.bar{position:absolute;inset:auto 0 0;height:2px;background:linear-gradient(90deg,#6d3bff,#d5b3ff);transform-origin:left;animation:load 3.3s cubic-bezier(.3,0,.3,1) both}
@keyframes rise{from{opacity:0;transform:scale(.82)}}
@keyframes pass{from{transform:none}85%{opacity:1}to{transform:translate(62%,62%);opacity:0}}
@keyframes ring{0%{opacity:.9;transform:scale(1)}100%{opacity:0;transform:scale(2.3)}}
@keyframes up{from{opacity:0;transform:translateY(12px)}}
@keyframes load{from{transform:scaleX(0)}}
@keyframes breathe{50%{transform:scale(1.035)}}
@media (prefers-reduced-motion:reduce){*,.orb{animation:none!important}.moon,.ring{display:none}}
</style>
<div class="orb"><img src="${logo}"><i class="moon"></i><i class="ring"></i><i class="ring two"></i></div>
<h1>Vio</h1><p>${tr('main.updatedTo', { v: version })}</p><div class="bar"></div>
<audio src="${sound}" autoplay></audio>`;
}

function start() {
  const version = app.getVersion();
  if (!isFirstStartAfterUpdate(app.getPath('userData'), version)) return;
  let done;
  finished = new Promise((resolve) => (done = resolve));
  let timer = setTimeout(done, NO_PICTURE);
  try {
    win = new BrowserWindow({
      width: 520,
      height: 360,
      center: true,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      closable: false,
      title: 'Vio',
      icon: path.join(__dirname, '..', '..', 'build', 'vio-512.png'),
      backgroundColor: '#050507',
      webPreferences: {
        sandbox: true,
        javascript: false,
        partition: 'splash',
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    win.once('ready-to-show', () => {
      if (!win || win.isDestroyed()) return;
      win.show();
      clearTimeout(timer);
      timer = setTimeout(done, LEAST);
    });
    win.webContents.on('input-event', (_event, input) => {
      if (input.type === 'mouseDown' || input.type === 'rawKeyDown') done();
    });
    win.webContents.once('render-process-gone', done);
    void win
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(version))}`)
      .catch(done);
  } catch (err) {
    console.warn('[splash]', err && err.message);
    done();
  }
}

/** Shows the browser once the picture had its time. */
function whenOver(show) {
  if (!finished) return show();
  void finished.then(() => {
    finished = null;
    show();
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  });
}

module.exports = { start, whenOver, isFirstStartAfterUpdate };
