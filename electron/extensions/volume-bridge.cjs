'use strict';

const { webContents } = require('electron');

async function applyGuestVolumeGain(guestWc, percent) {
  if (!guestWc || guestWc.isDestroyed()) return { ok: false };
  const gain = Math.max(0, Math.min(8, Number(percent) / 100));
  const js = `(() => {
    const g = ${JSON.stringify(gain)};
    try {
      if (!window.__vioAudioBoost) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return { ok: false, error: 'no-audio-context' };
        const ctx = new AC();
        const gainNode = ctx.createGain();
        gainNode.connect(ctx.destination);
        gainNode.gain.value = 1;
        const wrap = (el) => {
          if (!el || el.__vioVolWrapped) return;
          try {
            const src = ctx.createMediaElementSource(el);
            src.connect(gainNode);
            el.__vioVolWrapped = true;
          } catch (_) { /* already connected / CORS */ }
        };
        document.querySelectorAll('audio,video').forEach(wrap);
        new MutationObserver(() => {
          document.querySelectorAll('audio,video').forEach(wrap);
        }).observe(document.documentElement, { childList: true, subtree: true });
        window.__vioAudioBoost = { ctx, gainNode };
        try { ctx.resume(); } catch (_) {}
      }
      window.__vioAudioBoost.gainNode.gain.setTargetAtTime(g, window.__vioAudioBoost.ctx.currentTime, 0.02);
      return { ok: true, gain: g };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  })()`;
  try {
    const res = await guestWc.executeJavaScript(js, true);
    return res && typeof res === 'object' ? res : { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function resolveGuestForVolume(preferredId, ses, activeTab) {
  if (preferredId != null) {
    const wc = webContents.fromId(Number(preferredId));
    if (wc && !wc.isDestroyed() && wc.getType?.() === 'webview' && wc.session === ses) {
      return wc;
    }
  }
  try {
    const active = activeTab();
    if (active && !active.isDestroyed() && active.getType?.() === 'webview') return active;
  } catch {}
  try {
    for (const wc of webContents.getAllWebContents()) {
      if (wc.isDestroyed()) continue;
      if (wc.getType?.() !== 'webview') continue;
      if (wc.session !== ses) continue;
      if (typeof wc.isCurrentlyAudible === 'function' && wc.isCurrentlyAudible()) return wc;
    }
  } catch {}
  return null;
}

/**
 * Volume extensions need chrome.tabCapture, which Electron does not have. Their slider is read in the
 * popup and the volume is set in the page instead.
 */
function wireTabCaptureVolumeBridge(popupWc, guestHintId, ses, activeTab) {
  if (!popupWc || popupWc.isDestroyed()) return;
  if (popupWc.__vioVolBridge) return;
  popupWc.__vioVolBridge = true;

  const onConsole = (_e, _level, message) => {
    const m = /^__VIO_VOL__=(-?[\d.]+)$/.exec(String(message || ''));
    if (!m) return;
    const percent = Number(m[1]);
    if (!Number.isFinite(percent)) return;
    const guest = resolveGuestForVolume(guestHintId, ses, activeTab);
    if (!guest) return;
    void applyGuestVolumeGain(guest, percent);
  };
  popupWc.on('console-message', onConsole);
  popupWc.once('destroyed', () => {
    try {
      popupWc.removeListener('console-message', onConsole);
    } catch {}
  });

  const inject = async () => {
    try {
      await popupWc.executeJavaScript(
        `(() => {
          if (window.__vioVolHook) return true;
          window.__vioVolHook = true;
          const send = (v) => { try { console.log('__VIO_VOL__=' + v); } catch (_) {} };
          const bind = () => {
            const nodes = document.querySelectorAll(
              '.js-volume-slider__slider, input[type=range], [class*="volume"] input[type=range]'
            );
            nodes.forEach((s) => {
              if (s.__vioVolBound) return;
              s.__vioVolBound = true;
              const fire = () => send(s.value);
              s.addEventListener('input', fire);
              s.addEventListener('change', fire);
              fire();
            });
          };
          bind();
          new MutationObserver(bind).observe(document.documentElement, { childList: true, subtree: true });
          return true;
        })()`,
        true,
      );
    } catch (err) {
      console.warn('[ext] volume bridge inject', err && err.message);
    }
  };
  popupWc.on('dom-ready', () => {
    void inject();
  });
  popupWc.on('did-finish-load', () => {
    void inject();
  });
  void inject();
}

module.exports = { wireTabCaptureVolumeBridge, resolveGuestForVolume };
