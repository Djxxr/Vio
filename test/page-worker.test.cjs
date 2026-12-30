'use strict';

// The three preloads of service workers, in their order, with a contextBridge that works like Electron's.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const PRELOADS = [
  'electron/extensions/extension-preload.cjs',
  'node_modules/electron-chrome-extensions/dist/chrome-extension-api.preload.js',
  'electron/extensions/page-worker-preload.cjs',
].map((file) => fs.readFileSync(path.join(root, file), 'utf8'));

function workerOf(href) {
  const world = vm.createContext({ location: { href } });
  const calls = [];
  const electron = {
    contextBridge: {
      exposeInMainWorld(name, value) {
        if (Object.hasOwn(world, name)) throw new Error('Cannot bind an API on top of it');
        world.passed = value;
        vm.runInContext(
          `Object.defineProperty(globalThis, '${name}', { value: passed, enumerable: true }); delete globalThis.passed`,
          world,
        );
      },
      executeInMainWorld: ({ func, args = [] }) =>
        vm.runInContext(`(${func})`, world).call(undefined, ...args),
    },
    ipcRenderer: {
      invoke: (channel) => (calls.push(channel), Promise.resolve(null)),
      on() {},
      send() {},
    },
  };
  for (const code of PRELOADS) {
    const preload = vm.createContext({
      require: () => electron,
      process: { type: 'service-worker', contextIsolated: true },
      console: { error() {}, warn() {}, log() {} },
    });
    try {
      vm.runInContext(code, preload);
    } catch {
      // Electron logs it and goes on with the next one.
    }
  }
  return { left: Object.getOwnPropertyNames(world).includes('electron'), calls };
}

const page = workerOf('https://example.com/sw.js');
assert.equal(page.left, false, 'a page could tell Vio by its worker');
assert.deepEqual(page.calls, []);

const extension = workerOf('chrome-extension://abcdefghijklmnopabcdefghijklmnop/sw.js');
assert.equal(extension.left, true, 'extensions still get the functions');

console.log('page-worker.test.cjs OK');
