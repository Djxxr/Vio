'use strict';

const fs = require('fs');
const path = require('path');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { app, session } = require('electron');

const DEFAULT_BOOT = {
  hardwareAcceleration: true,
  linuxVideoDecode: false,
  skipAv1: false,
  smoothScrolling: true,
  backgroundThrottling: true,
  cacheMb: 256,
  memoryCapMb: 0,
  reduceRenderers: false,
};

function bootPath() {
  return path.join(app.getPath('userData'), 'perf-boot.json');
}

function loadBoot() {
  try {
    const raw = fs.readFileSync(bootPath(), 'utf8');
    return { ...DEFAULT_BOOT, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_BOOT };
  }
}

let skipFilms = false;
/** @type {Map<import('electron').Session, string>} */
const filmsPreloads = new Map();
/** Pages of ordinary tabs learn that films in AV1 would fall on the processor. */
function syncFilms(skip = skipFilms) {
  skipFilms = Boolean(skip);
  const second = require('../lib/second-account.cjs').opened();
  for (const ses of [session.fromPartition('persist:main'), second]) {
    if (!ses) continue;
    if (skipFilms && !filmsPreloads.has(ses)) {
      const filePath = path.join(__dirname, 'films-preload.cjs');
      filmsPreloads.set(ses, ses.registerPreloadScript({ type: 'frame', filePath }));
    } else if (!skipFilms && filmsPreloads.has(ses)) {
      ses.unregisterPreloadScript(filmsPreloads.get(ses));
      filmsPreloads.delete(ses);
    }
  }
}

function saveBoot(partial) {
  const next = { ...loadBoot(), ...partial };
  if (app.isReady()) syncFilms(next.skipAv1);
  try {
    writeAtomicSync(bootPath(), JSON.stringify(next, null, 2));
  } catch (e) {
    console.error('[perf] saveBoot', e);
  }
  return next;
}

// Call before app.ready
function applyBootSwitches() {
  const boot = loadBoot();

  if (!boot.hardwareAcceleration) {
    try {
      app.disableHardwareAcceleration();
    } catch {}
  }

  // Chromium trusts only some cards and drivers on Linux with films. A person who asks for it gets it on
  // the others too; without that the processor does the work, and jumps in a 4K film take a second.
  if (process.platform === 'linux' && boot.hardwareAcceleration && boot.linuxVideoDecode) {
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
    app.commandLine.appendSwitch(
      'enable-features',
      [
        'AcceleratedVideoDecodeLinuxGL',
        'AcceleratedVideoDecodeLinuxZeroCopyGL',
        'VaapiIgnoreDriverChecks',
        'VaapiOnNvidiaGPUs',
      ].join(','),
    );
  }

  if (!boot.smoothScrolling) {
    app.commandLine.appendSwitch('disable-smooth-scrolling');
  }

  if (boot.reduceRenderers) {
    app.commandLine.appendSwitch('renderer-process-limit', '3');
    app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512 --optimize-for-size');
  } else if (boot.memoryCapMb && boot.memoryCapMb > 0) {
    app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${boot.memoryCapMb}`);
  }

  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');

  if (boot.backgroundThrottling) {
    // Restore background throttling (Chromium default), do not add the disable flag
  } else {
    app.commandLine.appendSwitch('disable-background-timer-throttling');
  }

  return boot;
}

async function applySessionPerf(ses, opts = {}) {
  const mb = Math.max(32, Number(opts.cacheMb) || 256);
  try {
    if (typeof ses.setCacheSize === 'function') {
      ses.setCacheSize(mb * 1024 * 1024);
    }
  } catch {}
}

async function clearBrowsingCache() {
  for (const ses of require('../lib/second-account.cjs').ordinarySessions()) {
    await ses.clearCache();
    await ses.clearStorageData({
      storages: ['shadercache', 'serviceworkers', 'cachestorage'],
    });
  }
  return { ok: true };
}

/** Cookies and everything that sites keep. The data of extensions, like a password vault, stays. */
async function clearSiteData() {
  for (const ses of require('../lib/second-account.cjs').ordinarySessions()) {
    const own = ses.extensions.getAllExtensions().map((e) => `chrome-extension://${e.id}`);
    await ses.clearData({
      dataTypes: [
        'cookies',
        'localStorage',
        'indexedDB',
        'fileSystems',
        'webSQL',
        'serviceWorkers',
        // Also what a page stored for working offline, which can tell who is back.
        'cache',
      ],
      ...(own.length ? { excludeOrigins: own } : {}),
    });
  }
  return { ok: true };
}

/** Name of the graphics card. */
async function graphics() {
  const info = await Promise.race([
    app.getGPUInfo('complete').catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 3000, null)),
  ]);
  return { card: String(info?.auxAttributes?.glRenderer || '').slice(0, 160) };
}

async function getMemoryInfo() {
  try {
    const metrics = app.getAppMetrics();
    let workingSet = 0;
    let privateBytes = 0;
    for (const m of metrics) {
      workingSet += m.memory?.workingSetSize || 0;
      privateBytes += m.memory?.privateBytes || 0;
    }
    return {
      processes: metrics.length,
      workingSetMb: Math.round(workingSet / 1024),
      privateMb: Math.round(privateBytes / 1024),
      metrics: metrics.map((m) => ({
        type: m.type,
        cpu: m.cpu?.percentCPUUsage ?? 0,
        memMb: Math.round((m.memory?.workingSetSize || 0) / 1024),
      })),
    };
  } catch (e) {
    return { processes: 0, workingSetMb: 0, privateMb: 0, metrics: [], error: String(e) };
  }
}

module.exports = {
  syncFilms,
  loadBoot,
  saveBoot,
  applyBootSwitches,
  applySessionPerf,
  clearBrowsingCache,
  clearSiteData,
  getMemoryInfo,
  graphics,
  DEFAULT_BOOT,
};
