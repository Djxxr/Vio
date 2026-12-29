'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, clipboard, ClipboardItem, dialog } = require('electron');
const { t } = require('../lib/locale.cjs');

const WORLD = 7312;
const MAX_HEIGHT = 30_000;
const MAX_SHOTS = 60;
const MAX_FILE = 200 * 1024 * 1024;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Bars that stay on the screen would come back in every part of a long picture.
const PREPARE = `(() => {
  const root = document.scrollingElement || document.documentElement;
  const undo = [];
  const set = (el, name, value) => {
    undo.push([el, name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
    el.style.setProperty(name, value, 'important');
  };
  const state = { x: scrollX, y: scrollY, undo, late: [] };
  set(document.documentElement, 'scroll-behavior', 'auto');
  for (const el of document.querySelectorAll('body *')) {
    const { position } = getComputedStyle(el);
    if (position === 'sticky') set(el, 'position', 'static');
    if (position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.top <= 0 && r.height < innerHeight / 2) state.late.push(el);
    else set(el, 'visibility', 'hidden');
  }
  state.hideTop = () => state.late.splice(0).forEach((el) => set(el, 'visibility', 'hidden'));
  globalThis.vioShot = state;
  scrollTo(0, 0);
  return { height: root.scrollHeight, view: innerHeight, width: innerWidth };
})()`;
const SCROLL = (y) => `new Promise((done) => {
  if (${y} > 0) vioShot.hideTop();
  scrollTo(0, ${y});
  requestAnimationFrame(() => requestAnimationFrame(() => done(scrollY)));
  setTimeout(() => done(scrollY), 500);
})`;
const RESTORE = `(() => {
  const s = globalThis.vioShot;
  if (!s) return;
  delete globalThis.vioShot;
  for (const [el, name, value, priority] of s.undo.reverse()) el.style.setProperty(name, value, priority);
  scrollTo(s.x, s.y);
})()`;

/** In the full resolution of the screen, not in points. */
function toPng(image) {
  if (image.isEmpty()) return null;
  const png = image.toPNG({ scaleFactor: Math.max(...image.getScaleFactors(), 1) });
  return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
const busy = new WeakSet();

async function visiblePart(wc) {
  const shot = toPng(await wc.capturePage());
  if (!shot) return null;
  return { parts: [{ y: 0, png: shot.png }], width: shot.width, height: shot.height, cut: false };
}

/** Pictures of the page one screen after another; the window puts them together. */
async function wholePage(wc, onProgress) {
  const page = await run(wc, PREPARE);
  const parts = [];
  let width = 0;
  let scale = 1;
  try {
    const height = Math.min(page.height, MAX_HEIGHT, page.view * MAX_SHOTS);
    for (let y = 0; y < height; y += page.view) {
      const at = await run(wc, SCROLL(y));
      await wait(120); // Pictures that load only when they come into view.
      const shot = toPng(await wc.capturePage());
      if (!shot) break;
      width = shot.width;
      scale = width / page.width;
      parts.push({ y: Math.round(at * scale), png: shot.png });
      onProgress(Math.min(1, (y + page.view) / height));
      if (at < y) break;
    }
    return {
      parts,
      width,
      height: Math.round(height * scale),
      cut: page.height > height,
    };
  } finally {
    await run(wc, RESTORE).catch(() => {});
  }
}

async function capture(wc, whole, onProgress) {
  if (busy.has(wc)) return null;
  busy.add(wc);
  try {
    return whole ? await wholePage(wc, onProgress) : await visiblePart(wc);
  } finally {
    busy.delete(wc);
  }
}

function toImage(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_FILE) return null;
  const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return png.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n' ? png : null;
}

async function copy(bytes) {
  const png = toImage(bytes);
  if (!png) return { ok: false };
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
  return { ok: true };
}

async function save(sender, bytes, name) {
  const png = toImage(bytes);
  if (!png) return { ok: false };
  const base =
    String(name || '')
      // eslint-disable-next-line no-control-regex
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Vio';
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), {
    title: t('main.saveShot'),
    defaultPath: path.join(app.getPath('pictures'), `${base}.png`),
    filters: [{ name: 'PNG', extensions: ['png'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  await fs.promises.writeFile(filePath, png);
  return { ok: true };
}

module.exports = { capture, copy, save };
