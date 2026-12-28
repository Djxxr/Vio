'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { net } = require('electron');
const { isChromeExtensionId, isCrxSignedFor } = require('./chrome-extension-id.cjs');
const { newerVersionFromUpdateXml } = require('./extension-store.cjs');

function parseChromeStoreId(input) {
  const s = String(input || '').trim();
  const m =
    s.match(/chrome\.google\.com\/webstore\/detail\/[^/]+\/([a-p]{32})/i) ||
    s.match(/chromewebstore\.google\.com\/detail\/[^/]+\/([a-p]{32})/i) ||
    s.match(/\b([a-p]{32})\b/i);
  return m ? m[1].toLowerCase() : null;
}

function chromeProdVersion() {
  try {
    const { chromeFull } = require('../privacy/ua-chrome.cjs');
    if (typeof chromeFull === 'function') {
      const v = String(chromeFull() || '');
      if (/^\d+\.\d+\.\d+\.\d+/.test(v)) return v.split(' ')[0];
    }
  } catch {}
  const v = String(process.versions.chrome || process.versions.electron || '134.0.0.0');
  if (/^\d+\.\d+\.\d+\.\d+/.test(v)) return v.split(' ')[0];
  if (/^\d+\.\d+\.\d+/.test(v)) return `${v}.0`;
  return '134.0.0.0';
}

function chromeDownloadUa(prod) {
  try {
    const { buildChromeUa } = require('../privacy/ua-chrome.cjs');
    if (typeof buildChromeUa === 'function') return buildChromeUa();
  } catch {}
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${prod} Safari/537.36`;
}

/** Saves the package in `folder`. Only one signed with the key of this id is accepted. */
async function downloadCrx(extensionId, folder) {
  const id = String(extensionId || '').toLowerCase();
  if (!isChromeExtensionId(id)) throw new Error('Invalid extension ID');
  const prod = chromeProdVersion();
  const ua = chromeDownloadUa(prod);
  const urls = [
    `https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prodversion=${encodeURIComponent(prod)}&x=id%3D${id}%26installsource%3Dondemand%26uc`,
    `https://clients2.google.com/service/update2/crx?response=redirect&os=win&arch=x64&os_arch=x86_64&nacl_arch=x86-64&prod=chromiumcrx&prodchannel=&prodversion=${encodeURIComponent(prod)}&lang=en-US&acceptformat=crx2,crx3&x=id%3D${id}%26installsource%3Dondemand%26uc`,
  ];
  let lastErr = null;
  for (const url of urls) {
    try {
      const res = await net.fetch(url, {
        redirect: 'follow',
        headers: {
          'User-Agent': ua,
          Accept: 'application/x-chrome-extension,*/*',
        },
      });
      if (!res.ok) {
        lastErr = new Error(
          res.status === 404
            ? `Extension not in the store (HTTP 404) — check the ID`
            : `Pobieranie CRX: HTTP ${res.status}`,
        );
        continue;
      }
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length < 16) {
        lastErr = new Error('Empty CRX');
        continue;
      }
      const magic = buf.toString('utf8', 0, 4);
      if (magic !== 'Cr24') {
        lastErr = new Error(`Response is not a CRX file (magic=${JSON.stringify(magic)})`);
        continue;
      }
      if (!isCrxSignedFor(buf, id)) {
        lastErr = new Error('CRX signature does not match the extension id');
        continue;
      }
      const out = path.join(folder, `${id}.crx`);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(out, buf);
      return out;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('CRX download failed');
}

async function latestStoreVersion(storeId, current) {
  const prod = chromeProdVersion();
  const url =
    'https://clients2.google.com/service/update2/crx?response=updatecheck&acceptformat=crx2,crx3' +
    `&prodversion=${encodeURIComponent(prod)}&x=${encodeURIComponent(`id=${storeId}&v=${current || '0'}&uc`)}`;
  const res = await net.fetch(url, { headers: { 'User-Agent': chromeDownloadUa(prod) } });
  if (!res.ok) return null;
  return newerVersionFromUpdateXml(await res.text(), current);
}

module.exports = { parseChromeStoreId, downloadCrx, latestStoreVersion };
