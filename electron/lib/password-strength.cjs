'use strict';

/**
 * Password strength by guessing (zxcvbn), not by counting character kinds: "Password123!" is
 * weak although it has all of them. The dictionaries (English, Polish, leaked passwords) take
 * half a second to load and ~50 MB, so they live in a worker that goes away when idle.
 */
const path = require('node:path');

const MAX_CHARS = 72;
const IDLE_MS = 60_000;

/** @type {import('node:worker_threads').Worker | null} */
let worker = null;
let idleTimer = null;
let nextId = 1;
/** @type {Map<number, (r: { score: number, log10: number }) => void>} */
const waiting = new Map();

/** When the worker cannot start: only length and variety, on the careful side. */
function roughEstimate(password) {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  const log10 = new Set(password).size * (0.45 + kinds * 0.12);
  return { log10 };
}

function stop() {
  clearTimeout(idleTimer);
  const w = worker;
  worker = null;
  for (const [id, done] of [...waiting]) {
    waiting.delete(id);
    done(null);
  }
  void w?.terminate();
}

function start() {
  const { Worker } = require('node:worker_threads');
  const w = new Worker(path.join(__dirname, 'password-strength-worker.cjs'));
  w.unref();
  w.on('message', ({ id, log10 }) => {
    const done = waiting.get(id);
    waiting.delete(id);
    done?.({ log10 });
  });
  w.on('error', (err) => {
    console.warn('[passwords] strength worker', err && err.message);
    if (worker === w) stop();
  });
  worker = w;
}

function estimate(password, userInputs) {
  return new Promise((resolve) => {
    try {
      if (!worker) start();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, IDLE_MS);
      idleTimer.unref?.();
      const id = nextId++;
      waiting.set(id, resolve);
      worker.postMessage({ id, password, userInputs });
    } catch {
      resolve(null);
    }
  });
}

/** Guesses (as a power of ten) → 0–5. */
function scoreFor(log10) {
  const steps = [3, 6, 8, 10, 14];
  return steps.filter((s) => log10 >= s).length;
}

/** @returns {Promise<{ score: number, length: number }>} */
async function strength(password, userInputs = []) {
  const pw = String(password || '');
  if (!pw) return { score: 0, length: 0 };
  const inputs = userInputs.map(String).filter((s) => s.length >= 3);
  const cut = pw.slice(0, MAX_CHARS);
  const res = (await estimate(cut, inputs)) || roughEstimate(cut);
  return { score: scoreFor(res.log10), length: pw.length };
}

module.exports = { strength, stop };
