'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ipcMain, webContents } = require('electron');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { matchesUrl, isSite } = require('./match-patterns.cjs');
const { mayReach } = require('./site-access.cjs');

// chrome.userScripts, which Electron does not have. Script managers for Chrome cannot run a single
// script without it.

const FIRST_WORLD = 5000;
const DEFAULT_WORLD = '';

const globFits = (glob, url) =>
  new RegExp(
    `^${String(glob)
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  ).test(url);

function runsOn(script, url) {
  const list = (key) => (Array.isArray(script[key]) ? script[key].map(String) : []);
  const { matches, includeGlobs } = {
    matches: list('matches'),
    includeGlobs: list('includeGlobs'),
  };
  if (list('excludeMatches').some((p) => matchesUrl(p, url))) return false;
  if (list('excludeGlobs').some((g) => globFits(g, url))) return false;
  return matches.some((p) => matchesUrl(p, url)) || includeGlobs.some((g) => globFits(g, url));
}

function validate(script, known) {
  const id = String(script?.id || '');
  if (!id || id.startsWith('_')) throw new Error("Script's ID must not be empty.");
  if (known.has(id)) throw new Error(`Duplicate script ID '${id}'`);
  if (!Array.isArray(script.js) || !script.js.length) {
    throw new Error(`User script with ID '${id}' must specify at least one js source.`);
  }
  for (const p of [...(script.matches || []), ...(script.excludeMatches || [])]) {
    if (!isSite(String(p)))
      throw new Error(`Script with ID '${id}' has an invalid match pattern '${p}'.`);
  }
}

/**
 * @param {object} deps
 * @param {Electron.Session} deps.ses
 * @param {string} deps.folder Where the scripts wait for the next start.
 * @param {(id: string) => string | null} deps.pathOf Folder of the extension.
 */
function createUserScripts({ ses, handle, router, store, folder, pathOf }) {
  const permission = { permission: 'userScripts' };
  const states = new Map();
  let preloadId = null;

  const fileOf = (id) => path.join(folder, `${id}.json`);
  function stateOf(id) {
    if (!states.has(id)) {
      let saved = { scripts: [], worlds: [] };
      try {
        saved = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
      } catch {
        // Nothing saved yet.
      }
      states.set(id, {
        scripts: new Map(saved.scripts.map((s) => [s.id, s])),
        worlds: new Map(saved.worlds.map((w) => [w.worldId, w])),
      });
    }
    return states.get(id);
  }
  function save(id) {
    const { scripts, worlds } = stateOf(id);
    fs.mkdirSync(folder, { recursive: true });
    writeAtomicSync(
      fileOf(id),
      JSON.stringify({ scripts: [...scripts.values()], worlds: [...worlds.values()] }),
      'utf8',
    );
    watchPages();
  }
  // Pages without user scripts must not pay for them.
  function watchPages() {
    const needed = [...states].some(([id, s]) => s.scripts.size && ses.extensions.getExtension(id));
    if (needed && !preloadId) {
      preloadId = ses.registerPreloadScript({
        type: 'frame',
        filePath: path.join(__dirname, 'user-scripts-preload.cjs'),
      });
    } else if (!needed && preloadId) {
      ses.unregisterPreloadScript(preloadId);
      preloadId = null;
    }
  }

  const sourcesOf = (id, js) =>
    js.flatMap((source, i) => {
      if (typeof source.code === 'string')
        return [{ code: source.code, url: `user-script:${id}/${i}` }];
      const dir = pathOf(id);
      const file = dir && path.join(dir, path.normalize(`/${String(source.file || '')}`));
      if (!file || !fs.existsSync(file)) return [];
      return [
        { code: fs.readFileSync(file, 'utf8'), url: `chrome-extension://${id}/${source.file}` },
      ];
    });

  const numbers = new Map();
  const worldNumber = (id, worldId) => {
    const key = `${id} ${worldId}`;
    if (!numbers.has(key)) numbers.set(key, FIRST_WORLD + numbers.size);
    return numbers.get(key);
  };
  function worldOf(id, worldId = DEFAULT_WORLD) {
    const { worlds } = stateOf(id);
    return {
      ...worlds.get(DEFAULT_WORLD),
      ...worlds.get(worldId),
      number: worldNumber(id, worldId),
      extension: id,
    };
  }

  function forPage(url) {
    const worlds = new Map();
    const scripts = [];
    for (const [id, state] of states) {
      const extension = ses.extensions.getExtension(id);
      if (!extension || !mayReach(extension, url)) continue;
      for (const script of state.scripts.values()) {
        if (!runsOn(script, url)) continue;
        const main = script.world === 'MAIN';
        const world = main ? null : worldOf(id, script.worldId);
        if (world) worlds.set(world.number, world);
        scripts.push({
          number: world?.number || 0,
          runAt: script.runAt || 'document_idle',
          sources: sourcesOf(id, script.js),
        });
      }
    }
    return { worlds: [...worlds.values()], scripts };
  }

  handle(
    'userScripts.register',
    ({ extension }, scripts) => {
      const { scripts: known } = stateOf(extension.id);
      const seen = new Set(known.keys());
      for (const s of scripts) {
        validate(s, seen);
        seen.add(s.id);
      }
      for (const s of scripts) known.set(s.id, s);
      save(extension.id);
    },
    permission,
  );
  handle(
    'userScripts.update',
    ({ extension }, scripts) => {
      const { scripts: known } = stateOf(extension.id);
      for (const s of scripts) {
        if (!known.has(s.id))
          throw new Error(`Script with ID '${s.id}' does not exist or is not fully registered`);
      }
      for (const s of scripts) known.set(s.id, { ...known.get(s.id), ...s });
      save(extension.id);
    },
    permission,
  );
  const chosen = (id, filter) =>
    [...stateOf(id).scripts.values()].filter((s) => !filter?.ids || filter.ids.includes(s.id));
  handle(
    'userScripts.unregister',
    ({ extension }, filter) => {
      for (const s of chosen(extension.id, filter)) stateOf(extension.id).scripts.delete(s.id);
      save(extension.id);
    },
    permission,
  );
  handle(
    'userScripts.getScripts',
    ({ extension }, filter) => chosen(extension.id, filter),
    permission,
  );
  handle(
    'userScripts.configureWorld',
    ({ extension }, world = {}) => {
      const worldId = world.worldId || DEFAULT_WORLD;
      stateOf(extension.id).worlds.set(worldId, { ...world, worldId });
      save(extension.id);
    },
    permission,
  );
  handle(
    'userScripts.getWorldConfigurations',
    ({ extension }) => [...stateOf(extension.id).worlds.values()],
    permission,
  );
  handle(
    'userScripts.resetWorldConfiguration',
    ({ extension }, worldId) => {
      stateOf(extension.id).worlds.delete(worldId || DEFAULT_WORLD);
      save(extension.id);
    },
    permission,
  );
  handle(
    'userScripts.execute',
    async ({ extension }, injection) => {
      const tab = store.getTabById(injection?.target?.tabId);
      if (!tab || tab.getType() !== 'webview')
        throw new Error(`No tab with id: ${injection?.target?.tabId}`);
      if (!mayReach(extension, tab.getURL()))
        throw new Error('Cannot access contents of the page.');
      const sources = sourcesOf(extension.id, injection.js || []);
      let result;
      if (injection.world === 'MAIN') {
        for (const { code } of sources) result = await tab.executeJavaScript(code);
      } else {
        const { number } = worldOf(extension.id, injection.worldId);
        result = await tab.executeJavaScriptInIsolatedWorld(number, sources);
      }
      return [{ frameId: 0, documentId: '', result }];
    },
    permission,
  );

  // --- messages from the scripts to their extension ---

  const isPage = (event) =>
    event.sender.session === ses &&
    event.sender.getType() === 'webview' &&
    event.senderFrame === event.sender.mainFrame;
  const mayTalk = (id, event) => {
    if (!isPage(event) || !states.has(id)) return false;
    const extension = ses.extensions.getExtension(id);
    return Boolean(extension && mayReach(extension, event.sender.getURL()));
  };
  const senderOf = (id, event) => ({
    id,
    url: event.sender.getURL(),
    origin: event.senderFrame.origin,
    frameId: 0,
    documentLifecycle: 'active',
    tab: store.tabDetailsCache.get(event.sender.id) || { id: event.sender.id },
  });
  const waiting = new Map();
  let requests = 0;
  const ports = new Map();

  ipcMain.on('vio:user-scripts', (event, url) => {
    event.returnValue = isPage(event) ? forPage(String(url)) : null;
  });
  ipcMain.handle('vio:user-script-message', (event, id, message) => {
    if (!mayTalk(id, event)) throw new Error('Could not establish connection.');
    const request = ++requests;
    return new Promise((resolve) => {
      const hosts = (router.listeners.get('vio.userScriptMessage') || []).filter(
        (l) => l.extensionId === id,
      );
      waiting.set(request, { id, resolve, left: hosts.length });
      router.sendEvent(id, 'vio.userScriptMessage', request, message, senderOf(id, event));
      setTimeout(() => waiting.delete(request) && resolve(undefined), 5 * 60_000).unref?.();
    });
  });
  ipcMain.on('vio:user-script-port', (event, id, portId, kind, value) => {
    if (!mayTalk(id, event)) return;
    const page = event.sender;
    if (kind === 'open') {
      ports.set(portId, { id, page: page.id });
      const close = () => {
        if (ports.delete(portId)) router.sendEvent(id, 'vio.userScriptPort', portId, 'close');
      };
      page.once('did-navigate', close);
      page.once('destroyed', close);
    } else if (ports.get(portId)?.page !== page.id) return;
    if (kind === 'close') ports.delete(portId);
    router.sendEvent(
      id,
      'vio.userScriptPort',
      portId,
      kind,
      value,
      kind === 'open' ? senderOf(id, event) : undefined,
    );
  });
  ipcMain.on('vio:user-script-answer', (event, id, request, value) => {
    const entry = waiting.get(request);
    if (!mayTalk(id, event) || entry?.page !== event.sender.id) return;
    waiting.delete(request);
    entry.resolve({ value });
  });
  /** Null when no user script of the extension answered. */
  handle('vio.tellUserScripts', ({ extension }, tabId, message) => {
    const page = store.getTabById(tabId);
    const running = page?.getType() === 'webview' && states.get(extension.id)?.scripts.size;
    if (!running || !mayReach(extension, page.getURL())) return null;
    const request = ++requests;
    return new Promise((resolve) => {
      waiting.set(request, { page: page.id, resolve });
      page.send('vio:user-script-tell', extension.id, request, message);
      setTimeout(() => waiting.delete(request) && resolve(null), 60_000).unref?.();
    });
  });
  handle('vio.userScriptReply', ({ extension }, request, value, known) => {
    const entry = waiting.get(request);
    if (entry?.id !== extension.id) return;
    entry.left -= 1;
    if (known === false && entry.left > 0) return;
    waiting.delete(request);
    entry.resolve(value);
  });
  handle('vio.userScriptPort', ({ extension }, portId, kind, value) => {
    const port = ports.get(portId);
    if (port?.id !== extension.id) return;
    if (kind === 'close') ports.delete(portId);
    const page = webContents.fromId(port.page);
    if (page && !page.isDestroyed()) page.send('vio:user-script-port', portId, kind, value);
  });

  return {
    /** The extension has been loaded: its scripts from the last time work at once. */
    load(id) {
      if (fs.existsSync(fileOf(id))) stateOf(id);
      watchPages();
    },
    unload: watchPages,
    forget(id) {
      states.delete(id);
      fs.rmSync(fileOf(id), { force: true });
      watchPages();
    },
  };
}

module.exports = { createUserScripts, runsOn };
