'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, utilityProcess } = require('electron');
const models = require('./models.cjs');

/** A world of its own in the page: scripts of the page see neither the code nor its variables. */
const WORLD = 7311;
const IDLE_MS = 60_000;
const ANSWER_MS = 90_000;
const script = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');

/* The engine. */

let engine = null;
let idle = null;
let lastId = 0;
const waiting = new Map();

function endEngine(reason = 'stopped') {
  clearTimeout(idle);
  const old = engine;
  engine = null;
  for (const { reject, timer } of waiting.values()) {
    clearTimeout(timer);
    reject(new Error(reason));
  }
  waiting.clear();
  old?.kill();
}

function startEngine() {
  const child = utilityProcess.fork(path.join(__dirname, 'engine.cjs'), [], {
    serviceName: 'Vio translator',
    stdio: 'ignore',
  });
  child.on('message', ({ id, texts, error }) => {
    const wait = waiting.get(id);
    if (!wait) return;
    waiting.delete(id);
    clearTimeout(wait.timer);
    if (error) wait.reject(new Error(error));
    else wait.resolve(texts);
  });
  child.on('exit', () => {
    if (engine === child) endEngine('The translator stopped');
  });
  return child;
}

function ask(keys, texts) {
  clearTimeout(idle);
  engine ||= startEngine();
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => endEngine('The translator does not answer'), ANSWER_MS);
    waiting.set(id, { resolve, reject, timer });
    engine.postMessage({ id, route: models.route(keys), texts });
  }).finally(() => {
    clearTimeout(idle);
    if (!waiting.size) idle = setTimeout(endEngine, IDLE_MS);
  });
}

/* Pages. */

const pages = new Map(); // webContents id -> { keys }

const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);

function onHttp(wc) {
  try {
    return /^https?:$/.test(new URL(wc.getURL()).protocol);
  } catch {
    return false;
  }
}

async function detect(wc, to) {
  if (!onHttp(wc)) return null;
  const { lang } = (await run(wc, script('detect-script.js'))) || {};
  const from = /^[a-z]{2,3}$/.test(lang || '') ? { no: 'nb', nn: 'nb', iw: 'he' }[lang] || lang : '';
  const keys = from && models.routeKeys(from, to);
  return keys ? { from, to, bytes: models.missingBytes(keys) } : null;
}

async function work(wc, page) {
  await run(wc, script('page-script.js'));
  await run(wc, `vioTranslate.start(${JSON.stringify(page.to)})`);
  while (pages.get(wc.id) === page) {
    const batch = await run(wc, 'vioTranslate.next()');
    if (!Array.isArray(batch) || pages.get(wc.id) !== page) break;
    if (!batch.length) continue;
    const texts = await ask(
      page.keys,
      batch.map(([, html]) => String(html)),
    );
    if (pages.get(wc.id) !== page) break;
    await run(wc, `vioTranslate.apply(${JSON.stringify(batch.map(([id], i) => [id, texts[i]]))})`);
  }
}

function forget(wc) {
  pages.delete(wc.id);
}

const watched = new WeakSet();
function watch(wc) {
  if (watched.has(wc)) return;
  watched.add(wc);
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) forget(wc);
  });
  wc.once('destroyed', () => forget(wc));
}

const downloads = new Map(); // route -> { promise, stop, listeners }

/** Several tabs may wait for the same language. */
function getModels(keys, onProgress) {
  const name = keys.join();
  let job = downloads.get(name);
  if (!job) {
    const stop = new AbortController();
    const listeners = new Set();
    const tell = (p) => listeners.forEach((fn) => fn(p));
    const promise = models
      .download(keys, { signal: stop.signal, onProgress: tell })
      .finally(() => downloads.delete(name));
    job = { promise, stop, listeners };
    downloads.set(name, job);
  }
  job.listeners.add(onProgress);
  return job.promise;
}

async function start(wc, { from, to }, onState) {
  const keys = onHttp(wc) ? models.routeKeys(String(from), String(to)) : null;
  if (!keys) return { ok: false };
  watch(wc);
  const url = wc.getURL();
  if (models.missingBytes(keys)) {
    let last = 0;
    try {
      await getModels(keys, ({ done, total }) => {
        if (done < total && Date.now() - last < 150) return;
        last = Date.now();
        onState({ state: 'downloading', done, total });
      });
    } catch (err) {
      return { ok: false, error: err.name === 'AbortError' ? 'cancelled' : 'download' };
    }
  }
  if (wc.isDestroyed() || wc.getURL() !== url) return { ok: false, error: 'gone' };
  const page = { keys, to: String(to) };
  pages.set(wc.id, page);
  onState({ state: 'on' });
  work(wc, page).catch((err) => {
    if (pages.get(wc.id) !== page) return;
    console.warn('[translate]', err.message);
    if (/^damaged /.test(err.message)) {
      endEngine();
      models.dropDamaged(keys);
    }
    void stop(wc);
    onState({ state: 'error' });
  });
  return { ok: true };
}

async function stop(wc) {
  if (!pages.delete(wc.id)) return;
  await run(wc, 'globalThis.vioTranslate?.stop()').catch(() => {});
}

const cancelDownload = ({ from, to }) =>
  downloads.get((models.routeKeys(String(from), String(to)) || []).join())?.stop.abort();

function remove(key) {
  endEngine();
  models.remove(String(key));
}

app.on('will-quit', () => endEngine());

module.exports = { detect, start, stop, cancelDownload, list: models.list, remove };
