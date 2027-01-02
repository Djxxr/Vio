'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { dataFile } = require('../lib/data-file.cjs');
const { writeAtomicSync } = require('../lib/atomic-write.cjs');
const { app } = require('electron');
const uaChrome = require('./ua-chrome.cjs');
const uaBrands = require('./ua-brands.cjs');
const googleAuth = require('./google-auth.cjs');
const site = require('../lib/site.cjs');
const { reachesLocal } = require('./local-network.cjs');
const { fingerprintNoise } = require('./fingerprint-noise.cjs');
const { cleanLinks } = require('./clean-links.cjs');
const { openers, headersFrom } = require('./opened-by-page.cjs');

function chromeVersion() {
  return uaChrome.chromeMajor();
}

function buildChromeUa() {
  return uaChrome.buildChromeUa();
}

let CHROME_UA = buildChromeUa();

const TRACKING_PARAMS = new Set([
  'utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','utm_name',
  'fbclid','gclid','gclsrc','dclid','gbraid','wbraid','mc_eid','mc_cid','igshid','igsh',
  'mibextid','twclid','msclkid','yclid','_hsenc','_hsmi','vero_id','ref_src','ref_url','si','spm',
  'gad_source','gad_campaignid','srsltid','ttclid','li_fat_id','ysclid','ymclid','_openstat','wickedid',
  'mkt_tok','rb_clickid','vero_conv','hsctatracking','__hssc','__hstc','__hsfp','oly_anon_id','oly_enc_id',
  'ml_subscriber','ml_subscriber_hash','_branch_match_id','irclickid','epik','sc_cid','ef_id','s_kwcid',
]);

const SENSITIVE_HOST_RE =
  /(^|\.)(consent\.google|accounts\.google|login\.microsoftonline|login\.live|appleid\.apple|id\.apple|discord\.com|stripe\.com|paypal\.com|braintree|adyen|checkout\.|3dsecure|secure\.|bank|pkobp|mbank|ing\.pl|santander|alior|millennium|recaptcha|hcaptcha|challenges\.cloudflare|turnstile)/i;

let cfg = {
  enabled: true,
  stripTracking: true,
  secGpc: true,
  dnt: false,
  referrerPolicy: true,
  thirdPartyCookies: 'trackers',
  httpsOnly: 'upgrade',
  chromeUa: true,
  webRtc: 'public_only',
  fingerprint: false,
  localNetwork: 'ask',
  siteExceptions: [],
  clearOnQuit: false,
  clearOnQuitKeep: [],
};

const PRELOAD = path.join(__dirname, 'privacy-preload.cjs');
const attached = new Set();
const noisePreloads = new WeakMap();
const seeds = new WeakMap();

const storePath = () => dataFile(app.getPath('userData'), 'privacy.json');

/** Drops entries such as `com.pl`, saved by older versions: they switched off every .com.pl site. */
function validExceptions(list) {
  return [...new Set(list.map(String))].filter((x) => x && !site.isPublicSuffix(x));
}

function loadSiteExceptions() {
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    if (Array.isArray(raw.siteExceptions)) cfg.siteExceptions = validExceptions(raw.siteExceptions);
  } catch {}
}

function saveSiteExceptions() {
  try {
    writeAtomicSync(storePath(), JSON.stringify({ siteExceptions: cfg.siteExceptions }, null, 2), { mode: 0o600 });
  } catch (e) {
    console.warn('[privacy] save', e);
  }
}

const hostOf = site.remember((url) => {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}, 256);

function registrableHint(host) {
  return site.siteOf(host);
}

function isException(urlOrHost) {
  if (!cfg.siteExceptions.length) return false;
  const h = urlOrHost.includes('://') ? hostOf(urlOrHost) : String(urlOrHost || '').toLowerCase();
  if (!h) return false;
  const base = registrableHint(h);
  return cfg.siteExceptions.some((ex) => {
    const e = String(ex).toLowerCase().replace(/^www\./, '');
    return h === e || h.endsWith('.' + e) || base === e;
  });
}

function isSensitive(url) {
  return SENSITIVE_HOST_RE.test(hostOf(url));
}

function isGoogleAuthUrl(url) {
  return googleAuth.isGoogleAuthUrl(url);
}

function stripSecChUaHeaders(headers) {
  googleAuth.stripSecChUaHeaders(headers);
}

function setRequestHeader(headers, name, value) {
  googleAuth.setRequestHeader(headers, name, value);
}

/** Case-insensitive header get (Chromium HTTP/2 lowercase keys). */
function getRequestHeader(headers, name) {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers || {})) {
    if (key.toLowerCase() === lower) return String(headers[key] || '');
  }
  return '';
}

/**
 * Tandem-style Client Hints: strip duplicates, keep Chromium GREASE, add Google Chrome,
 * write lowercase keys only (capitalized keys do not overwrite HTTP/2).
 */
function applyChromeClientHints(headers) {
  const major = chromeVersion();
  const full = uaChrome.chromeFull();
  const chromiumBrands = getRequestHeader(headers, 'sec-ch-ua');
  const chromiumFullList = getRequestHeader(headers, 'sec-ch-ua-full-version-list');
  const system = uaBrands.system(process.platform);
  const details = [
    ['sec-ch-ua-platform-version', `"${system.version}"`],
    ['sec-ch-ua-arch', '"x86"'],
    ['sec-ch-ua-bitness', '"64"'],
  ].filter(([name]) => getRequestHeader(headers, name));
  stripSecChUaHeaders(headers);
  headers['sec-ch-ua'] = googleAuth.withGoogleChromeBrand(chromiumBrands, major);
  headers['sec-ch-ua-mobile'] = '?0';
  headers['sec-ch-ua-platform'] = `"${system.name}"`;
  // The rest only where the site asked for it: Chrome does not send it to everyone either.
  for (const [name, value] of details) headers[name] = value;
  if (chromiumFullList) {
    headers['sec-ch-ua-full-version-list'] = googleAuth.withGoogleChromeBrand(
      chromiumFullList,
      full,
    );
  }
}

const GOOGLE_PAGE = /^https:\/\/(www\.)?google\.[a-z.]{2,6}\//i;

/** Google paints the first page it ever shows someone from this hint, and without it always in white. */
function addColorScheme(headers, { url, resourceType }) {
  if (resourceType !== 'mainFrame' || !GOOGLE_PAGE.test(url)) return;
  const dark = require('electron').nativeTheme?.shouldUseDarkColors;
  if (dark) headers['sec-ch-prefers-color-scheme'] = 'dark';
}

function setConfig(next) {
  const { siteExceptions, clearOnQuitKeep, ...rest } = next || {};
  cfg = { ...cfg, ...rest };
  if (Array.isArray(siteExceptions)) {
    cfg.siteExceptions = validExceptions(siteExceptions);
    saveSiteExceptions();
  }
  if (Array.isArray(clearOnQuitKeep)) {
    cfg.clearOnQuitKeep = clearOnQuitKeep.map(String);
  }
  for (const ses of attached) syncNoisePreload(ses);
  return getConfig();
}

function getConfig() {
  return {
    ...cfg,
    siteExceptions: [...cfg.siteExceptions],
    clearOnQuitKeep: [...(cfg.clearOnQuitKeep || [])],
  };
}

function addException(host) {
  const h = registrableHint(hostOf(host.includes('://') ? host : 'https://' + host) || host);
  if (!h || site.isPublicSuffix(h)) return getConfig();
  if (!cfg.siteExceptions.includes(h)) {
    cfg.siteExceptions.push(h);
    saveSiteExceptions();
  }
  return getConfig();
}

function removeException(host) {
  const h = registrableHint(hostOf(host.includes('://') ? host : 'https://' + host) || host);
  // Also entries for one subdomain of the site (older versions saved those).
  cfg.siteExceptions = cfg.siteExceptions.filter((x) => registrableHint(x) !== h);
  saveSiteExceptions();
  return getConfig();
}

function stripTrackingParams(url) {
  if (!cfg.stripTracking || !url || isException(url) || isSensitive(url)) return url;
  try {
    const u = new URL(url);
    if (!/^https?:$/i.test(u.protocol)) return url;
    let changed = false;
    for (const key of [...u.searchParams.keys()]) {
      const low = key.toLowerCase();
      if (TRACKING_PARAMS.has(low) || low.startsWith('utm_')) {
        u.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? u.toString() : url;
  } catch {
    return url;
  }
}

function applyBootSwitches() {
  try {
    app.commandLine.appendSwitch(
      'disable-features',
      [
        'NetworkPrediction',
        'AutofillServerCommunication',
        'InterestFeedContentSuggestions',
        'SafeBrowsingEnhancedProtection',
        'DestroyProfileOnBrowserClose',
      ].join(','),
    );
    app.commandLine.appendSwitch('disable-client-side-phishing-detection');
    app.commandLine.appendSwitch('disable-breakpad');
    app.commandLine.appendSwitch('disable-crash-reporter');
    app.commandLine.appendSwitch('disable-domain-reliability');
    // Note: disable-component-update can block Widevine CDM updates — left for privacy; Netflix may fail.
    app.commandLine.appendSwitch('disable-component-update');
  } catch (e) {
    console.warn('[privacy] boot switches', e);
  }
}

function attachToSession(ses, opts) {
  opts = opts || {};
  loadSiteExceptions();
  const isTrackerUrl = (url, pageUrl, type) => {
    return typeof opts.isTracker === 'function' && opts.isTracker(url, pageUrl, type);
  };
  /**
   * Must cookies of this request be dropped? The page is taken from the tab itself: judging by
   * the referrer let every request sent without one keep its cookies.
   */
  const dropsCookies = (details) => {
    if (!cfg.enabled || cfg.thirdPartyCookies === 'allow') return false;
    if (details.resourceType === 'mainFrame' || isException(details.url)) return false;
    const pageUrl = site.pageUrlOf(details);
    if (!pageUrl || isException(pageUrl)) return false;
    if (registrableHint(hostOf(pageUrl)) === registrableHint(hostOf(details.url))) return false;
    if (isSensitive(pageUrl)) return false;
    // The lists come before the host names that look like a bank or a login: secure.adserver.com is neither.
    if (isTrackerUrl(details.url, pageUrl, details.resourceType)) return true;
    return cfg.thirdPartyCookies === 'all' && !isSensitive(details.url);
  };
  /** A tracker the tab only passes through on its way to another page. */
  const isBounce = (details) =>
    cfg.enabled &&
    cfg.thirdPartyCookies !== 'allow' &&
    details.resourceType === 'mainFrame' &&
    details.statusCode >= 300 &&
    details.statusCode < 400 &&
    !isException(details.url) &&
    !isSensitive(details.url) &&
    isTrackerUrl(details.url, 'https://bounce.invalid/', 'script');
  /** Resolves to false when the request must not reach the computer or the home network. */
  const mayGoLocal = (details) => {
    if (!cfg.enabled || cfg.localNetwork === 'off') return true;
    const page = reachesLocal(details, site.pageUrlOf(details));
    if (!page || isException(page)) return true;
    if (cfg.localNetwork === 'block' || !opts.askLocalNetwork) return false;
    return opts.askLocalNetwork(details.webContents || null, new URL(page).origin);
  };

  attached.add(ses);
  syncNoisePreload(ses);

  ses.webRequest.onBeforeRequest?.(
    { urls: ['http://*/*', 'https://*/*'], types: ['mainFrame'] },
    (details, callback) => {
      const form = openers.takePost(details);
      if (form && details.webContents) {
        const wc = details.webContents;
        callback({ cancel: true });
        setImmediate(() => {
          if (!wc.isDestroyed()) wc.loadURL(details.url, form).catch(() => {});
        });
        return;
      }
      const to = cleanLinks.target(details);
      callback(to ? { redirectURL: to } : {});
    },
  );

  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    const sender = openers.senderOf(details);
    if (!sender) {
      checkLocal(details, callback);
      return;
    }
    headersFrom(sender, details, ses).then(
      (requestHeaders) => checkLocal({ ...details, referrer: sender.referrer || '', requestHeaders }, callback),
      (err) => {
        console.warn('[privacy] opened by a page', err && err.message);
        callback({ cancel: true });
      },
    );
  });

  function checkLocal(details, callback) {
    let local = false;
    try {
      local = mayGoLocal(details);
    } catch (err) {
      console.warn('[privacy] local network', err && err.message);
    }
    if (local === true) sendHeaders(details, callback);
    else Promise.resolve(local).then(
      (yes) => {
        if (yes) return sendHeaders(details, callback);
        opts.onBlocked?.(details);
        return callback({ cancel: true });
      },
      () => callback({ cancel: true }),
    );
  }

  function sendHeaders(details, callback) {
    if (/^wss?:/i.test(details.url)) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }
    try {
      const headers = { ...(details.requestHeaders || {}) };
      const cookieKey = Object.keys(headers).find((k) => k.toLowerCase() === 'cookie');
      if (cookieKey && dropsCookies(details)) delete headers[cookieKey];
      if (cfg.enabled && !isException(details.url)) {
        const sensitive = isSensitive(details.url);
        const googleAuthReq = isGoogleAuthUrl(details.url);
        if (cfg.chromeUa) {
          if (googleAuthReq) {
            // Wexond/Ferdium chromeless UA + Tandem: no forged Sec-CH-UA (CookieMismatch).
            CHROME_UA = buildChromeUa();
            setRequestHeader(headers, 'User-Agent', googleAuth.buildGoogleAuthUa(CHROME_UA));
            stripSecChUaHeaders(headers);
          } else {
            CHROME_UA = buildChromeUa();
            setRequestHeader(headers, 'User-Agent', CHROME_UA);
            applyChromeClientHints(headers);
            addColorScheme(headers, details);
          }
        }
        // Sec-GPC/DNT on accounts.google.com looks non-stock Chrome and trips login checks
        if (cfg.secGpc && !sensitive) headers['Sec-GPC'] = '1';
        if (cfg.dnt && !sensitive) headers['DNT'] = '1';
        if (cfg.referrerPolicy && !sensitive) {
          try {
            const page = details.referrer || headers.Referer || headers.referer;
            if (page) {
              const from = new URL(page);
              const to = new URL(details.url);
              if (from.origin !== to.origin) headers.Referer = from.origin + '/';
            }
          } catch {
            /* */
          }
        }
      }
      callback({ requestHeaders: headers });
    } catch (err) {
      console.warn('[privacy] onBeforeSendHeaders', err && err.message);
      try {
        callback({ requestHeaders: details.requestHeaders });
      } catch {
        /* */
      }
    }
  }

  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const names = Object.keys(details.responseHeaders || {}).filter(
        (k) => k.toLowerCase() === 'set-cookie',
      );
      if (names.length && (dropsCookies(details) || isBounce(details))) {
        const headers = { ...details.responseHeaders };
        for (const k of names) delete headers[k];
        callback({ responseHeaders: headers });
        return;
      }
    } catch (err) {
      console.warn('[privacy] onHeadersReceived', err && err.message);
    }
    callback({ responseHeaders: details.responseHeaders });
  });

  try {
    if (cfg.chromeUa) {
      CHROME_UA = buildChromeUa();
      ses.setUserAgent(CHROME_UA, uaChrome.languages());
    }
  } catch {}
  // Spellcheck is NOT disabled here — owned by electron/spellcheck.cjs + perfSpellcheck.
}

/** The page pays for this protection only while it is on. */
function syncNoisePreload(ses) {
  if (typeof ses.registerPreloadScript !== 'function') return;
  const on = cfg.enabled && cfg.fingerprint;
  const id = noisePreloads.get(ses);
  if (on && !id) {
    noisePreloads.set(ses, ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD }));
  } else if (!on && id) {
    ses.unregisterPreloadScript(id);
    noisePreloads.delete(ses);
  }
}

/** The script that blurs what the page can measure, or '' where it must not run. */
function pageNoise(ses, pageUrl) {
  if (!cfg.enabled || !cfg.fingerprint || !/^https?:/i.test(pageUrl)) return '';
  if (isException(pageUrl) || isSensitive(pageUrl)) return '';
  if (!seeds.has(ses)) seeds.set(ses, crypto.randomBytes(16));
  const seed = crypto
    .createHmac('sha256', seeds.get(ses))
    .update(registrableHint(hostOf(pageUrl)))
    .digest()
    .readUInt32LE(0);
  return `(${fingerprintNoise})(${seed});`;
}

/** Preloads run only in the page itself. Its frames get the same noise as the page. */
function protectFrames(contents) {
  contents.on('did-frame-navigate', (_event, url, _code, _status, isMainFrame, processId, routingId) => {
    if (isMainFrame || !cfg.fingerprint) return;
    try {
      const code = /^https?:/i.test(url) && !isSensitive(url) && pageNoise(contents.session, contents.getURL());
      if (!code) return;
      const frame = require('electron').webFrameMain.fromId(processId, routingId);
      frame?.executeJavaScript(code).catch(() => {});
    } catch (err) {
      console.warn('[privacy] frame noise', err && err.message);
    }
  });
}

function hardenGuest(wc) {
  if (!wc || wc.isDestroyed()) return;
  try {
    if (cfg.webRtc === 'public_only') wc.setWebRTCIPHandlingPolicy('default_public_interface_only');
    else if (cfg.webRtc === 'disable_udp') wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  } catch {}
  try {
    if (cfg.chromeUa) {
      CHROME_UA = buildChromeUa();
      wc.setUserAgent(CHROME_UA);
    }
  } catch {}
}

async function forgetSite(ses, originOrUrl) {
  let origin = originOrUrl;
  try {
    origin = new URL(originOrUrl.includes('://') ? originOrUrl : 'https://' + originOrUrl).origin;
  } catch {}
  await ses.clearStorageData({ origin });
  try {
    const cookies = await ses.cookies.get({ url: origin });
    for (const c of cookies) {
      const url = (c.secure ? 'https' : 'http') + '://' + String(c.domain || '').replace(/^\./, '') + (c.path || '/');
      await ses.cookies.remove(url, c.name);
    }
  } catch {}
  return { ok: true, origin };
}

const SITE_DATA = [
  'cookies',
  'localStorage',
  'indexedDB',
  'fileSystems',
  'webSQL',
  'serviceWorkers',
  'backgroundFetch',
  'cache',
];

function keepHostMatch(host, keepList) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const base = registrableHint(h);
  return (keepList || []).some((ex) => {
    const e = String(ex).toLowerCase().replace(/^www\./, '');
    return h === e || h.endsWith('.' + e) || base === e;
  });
}

/** Everything that sites keep, except the sites on the list. `visited` are addresses of pages, which tell
 *  the hosts of a kept site: storage belongs to one host, and not every host has a cookie. */
async function clearOnQuitIfNeeded(ses, visited = []) {
  if (!cfg.clearOnQuit || !ses) return { ok: true, skipped: true };
  const keep = Array.isArray(cfg.clearOnQuitKeep) ? cfg.clearOnQuitKeep : [];
  try {
    const kept = new Set();
    if (keep.length) {
      const hosts = keep.flatMap((h) => [h, `www.${h}`]);
      for (const c of await ses.cookies.get({})) hosts.push(c.domain);
      for (const url of visited) if (URL.canParse(url)) hosts.push(new URL(url).hostname);
      for (const raw of hosts) {
        const host = String(raw || '').replace(/^\./, '').toLowerCase();
        if (host && keepHostMatch(host, keep)) kept.add(host);
      }
    }
    const excludeOrigins = [...kept]
      .flatMap((host) => [`https://${host}`, `http://${host}`])
      .filter((origin) => URL.canParse(origin))
      // The data of extensions, like a password vault, stays.
      .concat(ses.extensions.getAllExtensions().map((e) => `chrome-extension://${e.id}`));
    await ses.clearData({
      dataTypes: SITE_DATA,
      ...(excludeOrigins.length ? { excludeOrigins } : {}),
    });
    return { ok: true, kept: kept.size };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

// A new network process knows nothing of encrypted DNS: after the old one died, names went out in plain text
// until the next start. At the time of the news the old one can still be the one that hears the answer.
let doh = null;
function keepDoh() {
  app.on('child-process-gone', (_event, { serviceName }) => {
    if (serviceName !== 'network.mojom.NetworkService') return;
    for (const ms of [0, 50, 300, 1500]) setTimeout(() => setResolver(...doh), ms);
  });
}

function applyDoh(mode, custom) {
  if (!doh) keepDoh();
  doh = [mode, custom];
  return setResolver(mode, custom);
}

function setResolver(mode, custom) {
  try {
    if (mode === 'off') {
      app.configureHostResolver({ enableBuiltInAlternateRouting: true });
      return { ok: true, mode: 'off' };
    }
    const servers = {
      automatic: ['https://dns.quad9.net/dns-query', 'https://cloudflare-dns.com/dns-query'],
      quad9: ['https://dns.quad9.net/dns-query'],
      cloudflare: ['https://cloudflare-dns.com/dns-query'],
      mullvad: ['https://doh.mullvad.net/dns-query'],
      nextdns: ['https://dns.nextdns.io'],
      custom: custom ? [custom] : ['https://dns.quad9.net/dns-query'],
    };
    const list = servers[mode] || servers.automatic;
    app.configureHostResolver({
      secureDnsMode: mode === 'automatic' ? 'automatic' : 'secure',
      secureDnsServers: list,
      enableBuiltInAlternateRouting: true,
    });
    return { ok: true, mode: mode, servers: list };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

module.exports = {
  applyBootSwitches,
  attachToSession,
  hardenGuest,
  protectFrames,
  pageNoise,
  setConfig,
  getConfig,
  addException,
  removeException,
  isException,
  stripTrackingParams,
  forgetSite,
  clearOnQuitIfNeeded,
  applyDoh,
  chromeUa: function () { return CHROME_UA; },
  CHROME_UA,
};
