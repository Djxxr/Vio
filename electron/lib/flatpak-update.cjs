'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const LATEST = 'https://api.github.com/repos/Djxxr/Vio/releases/latest';

function isNewer(version, current) {
  const parts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
  const [a, b] = [parts(version), parts(current)];
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}

/** The newer release as { version, name, url, size, sha256 }, or null. */
function pickUpdate(release, current) {
  const version = String(release?.tag_name || '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version) || !isNewer(version, current)) return null;
  const file = (release.assets || []).find((a) => /^[\w.-]+\.flatpak$/.test(a?.name || ''));
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(file?.digest || '')?.[1];
  if (!sha256 || !String(file.browser_download_url).startsWith('https://github.com/Djxxr/Vio/')) {
    return null;
  }
  return { version, name: file.name, url: file.browser_download_url, size: file.size, sha256 };
}

async function check(fetch, current) {
  const res = await fetch(LATEST, { headers: { accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  return pickUpdate(await res.json(), current);
}

/** Saves the file in `dir` and returns its path. A file with a wrong checksum is removed. */
async function download(fetch, update, dir, onProgress) {
  const target = path.join(dir, update.name);
  const part = `${target}.part`;
  const res = await fetch(update.url);
  if (!res.ok || !res.body) throw new Error(`GitHub: HTTP ${res.status}`);
  const hash = crypto.createHash('sha256');
  const out = await fs.promises.open(part, 'w');
  try {
    let done = 0;
    for await (const chunk of res.body) {
      hash.update(chunk);
      await out.write(chunk);
      done += chunk.length;
      if (update.size) onProgress?.(Math.min(100, (done / update.size) * 100));
    }
    await out.close();
    if (hash.digest('hex') !== update.sha256) throw new Error('checksum mismatch');
    await fs.promises.rename(part, target);
  } catch (err) {
    await out.close().catch(() => {});
    await fs.promises.rm(part, { force: true });
    throw err;
  }
  return target;
}

module.exports = { isNewer, pickUpdate, check, download };
