'use strict';

/**
 * Session frame preload (registered by adblock-plus.cjs on sessions with Ghostery on).
 * Applies the engine's cosmetic CSS and scriptlets at document_start, before any page
 * script runs. Ghostery's own path asks main over async IPC and injects with
 * executeJavaScript once the page has loaded. That is too late for the rules that matter
 * most on YouTube: they mark the player's request so that no ads are sent at all. Cutting
 * ads out of the answer instead is what the site detects.
 * No page-visible API is exposed; the page cannot reach ipcRenderer.
 */
const { ipcRenderer, webFrame, contextBridge } = require('electron');

(function documentStart() {
  let href = '';
  try {
    href = String(window.location.href || '');
  } catch {
    return;
  }
  if (!/^https?:\/\//i.test(href)) return;
  let res = null;
  try {
    res = ipcRenderer.sendSync('shell:adblock-document-start', href);
  } catch {
    return;
  }
  if (!res || typeof res !== 'object') return;
  if (typeof res.styles === 'string' && res.styles) {
    try {
      webFrame.insertCSS(res.styles, { cssOrigin: 'user' });
    } catch {
      /* */
    }
  }
  for (const code of Array.isArray(res.isolated) ? res.isolated : []) {
    try {
      new Function(code)();
    } catch (err) {
      console.warn('[adblock] scriptlet', err && err.message);
    }
  }
  const scripts = Array.isArray(res.scripts) ? res.scripts : [];
  for (const code of scripts) {
    if (typeof code !== 'string' || !code) continue;
    try {
      // Synchronous, main world. The function source is serialized by Electron, so the
      // page CSP / Trusted Types do not apply (same as executeJavaScript).
      contextBridge.executeInMainWorld({ func: new Function(code) });
    } catch {
      try {
        void webFrame.executeJavaScript(code);
      } catch {
        /* */
      }
    }
  }
})();
