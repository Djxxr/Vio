'use strict';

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
    } catch {}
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
      contextBridge.executeInMainWorld({ func: new Function(code) });
    } catch {
      try {
        void webFrame.executeJavaScript(code);
      } catch {}
    }
  }
})();
