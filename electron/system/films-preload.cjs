'use strict';

// Registered only for ordinary tabs, and only while the graphics card plays VP9 but not AV1. YouTube picks
// AV1 even then, and the processor has to decode it. Without AV1 in the list it sends VP9.
const { contextBridge } = require('electron');

function hideAv1() {
  const isAv1 = (type) => /\bav01\b/i.test(String(type));
  const patch = (owner, name, answer) => {
    const own = owner?.[name];
    if (typeof own !== 'function') return;
    owner[name] = function (type, ...rest) {
      return isAv1(type) ? answer : Reflect.apply(own, this, [type, ...rest]);
    };
  };
  patch(window.MediaSource, 'isTypeSupported', false);
  patch(window.ManagedMediaSource, 'isTypeSupported', false);
  patch(window.HTMLMediaElement?.prototype, 'canPlayType', '');
  const media = window.MediaCapabilities?.prototype;
  const ask = media?.decodingInfo;
  if (ask) {
    media.decodingInfo = function (config) {
      return isAv1(config?.video?.contentType)
        ? Promise.resolve({ supported: false, smooth: false, powerEfficient: false })
        : Reflect.apply(ask, this, [config]);
    };
  }
}
if (/^(www|m|music)\.youtube\.com$/.test(location.hostname)) {
  try {
    contextBridge.executeInMainWorld({ func: hideAv1 });
  } catch (err) {
    console.warn('[films]', err && err.message);
  }
}
