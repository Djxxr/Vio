'use strict';

// The picture of a dragged tab once the pointer is outside every window of Vio. A page cannot draw there,
// so it is a small window of its own that follows the pointer and lets every click through.

const { BrowserWindow, screen } = require('electron');

const WIDTH = 180;
const MARGIN = 12;

let shown = null;

const plain = (text) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\s+/g, ' ');
const picture = (v, limit) =>
  typeof v === 'string' && v.length < limit && /^data:image\/[a-z+.-]+;base64,[\w+/=]+$/i.test(v)
    ? v
    : '';
const colour = (v, fallback) =>
  typeof v === 'string' && /^(#[\da-f]{3,8}|[a-z]+\([\d\s.,%/a-z+-]+\))$/i.test(v) ? v : fallback;

function page(look) {
  const thumb = picture(look.thumb, 400_000);
  const icon = picture(look.icon, 200_000);
  const title = plain(String(look.title || '').slice(0, 120));
  return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
html,body{margin:0;overflow:hidden;background:transparent}
div{box-sizing:border-box;width:${WIDTH}px;overflow:hidden;border-radius:10px;
border:1px solid ${colour(look.border, '#444')};background:${colour(look.back, '#1c1c1c')};
color:${colour(look.fore, '#ddd')};font:12px system-ui,sans-serif}
.t{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top}
p{display:flex;align-items:center;gap:6px;margin:0;padding:6px 8px}
span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style>
<div>${thumb ? `<img class="t" src="${thumb}">` : ''}<p>${
    icon ? `<img src="${icon}" width="14" height="14">` : ''
  }<span>${title}</span></p></div>`;
}

function hide() {
  if (!shown) return;
  const { win, timer, owner, onGone } = shown;
  shown = null;
  clearInterval(timer);
  if (!owner.isDestroyed()) owner.removeListener('closed', onGone);
  if (!win.isDestroyed()) win.destroy();
}

function show(owner, look) {
  hide();
  const height = picture(look.thumb, 400_000) ? 145 : 32;
  const win = new BrowserWindow({
    width: WIDTH,
    height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { sandbox: true, javascript: false, partition: 'tab-ghost' },
  });
  win.setIgnoreMouseEvents(true);
  const follow = () => {
    if (win.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    win.setBounds({ x: p.x + MARGIN, y: p.y + MARGIN, width: WIDTH, height });
  };
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return;
    follow();
    win.showInactive();
  });
  void win
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(look))}`)
    .catch(() => {});
  shown = { win, owner, onGone: hide, timer: setInterval(follow, 16) };
  owner.once('closed', hide);
}

const isGhost = (win) => shown?.win === win;

module.exports = { show, hide, isGhost, page };
