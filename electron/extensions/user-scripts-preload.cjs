'use strict';

// Runs the user scripts that a script manager (Tampermonkey, Violentmonkey…) registered for this page
// with chrome.userScripts. Added to web pages only while an extension has any.
(function userScripts() {
  if (!/^(https?|file):$/.test(location.protocol)) return;
  const { contextBridge, ipcRenderer, webFrame } = require('electron');
  const { worlds = [], scripts = [] } =
    ipcRenderer.sendSync('vio:user-scripts', location.href) || {};
  if (!scripts.length) return;

  const ports = new Map();
  ipcRenderer.on('vio:user-script-port', (_event, portId, kind, value) => {
    const port = ports.get(portId);
    if (!port) return;
    if (kind !== 'message') ports.delete(portId);
    port(kind, value);
  });

  // What the extension sends to this tab with chrome.tabs.sendMessage.
  const receivers = new Map();
  ipcRenderer.on('vio:user-script-tell', (_event, extension, request, message) => {
    const own = [...receivers].filter(([world]) => world.extension === extension);
    for (const [, receive] of own) receive(message, request);
    if (!own.length) ipcRenderer.send('vio:user-script-answer', extension, request);
  });

  for (const world of worlds) {
    if (world.csp)
      webFrame.setIsolatedWorldInfo(world.number, {
        securityOrigin: location.origin,
        csp: world.csp,
      });
    if (!world.messaging) continue;
    contextBridge.exposeInIsolatedWorld(world.number, '__vioBridge', {
      send: (message) => ipcRenderer.invoke('vio:user-script-message', world.extension, message),
      receive: (fn) => void receivers.set(world, fn),
      reply: (request, value) =>
        ipcRenderer.send('vio:user-script-answer', world.extension, request, value),
      connect: (name, receive) => {
        const portId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        ports.set(portId, receive);
        const tell = (kind, value) =>
          ipcRenderer.send('vio:user-script-port', world.extension, portId, kind, value);
        tell('open', name);
        return {
          post: (value) => tell('message', value),
          close: () => {
            ports.delete(portId);
            tell('close');
          },
        };
      },
    });
    void webFrame.executeJavaScriptInIsolatedWorld(world.number, [
      { code: `(${messaging})(${JSON.stringify(world.extension)})` },
    ]);
  }

  // chrome.runtime as a user script world has it in Chrome: only messages to its own extension.
  function messaging(id) {
    const bridge = globalThis.__vioBridge;
    const makeEvent = () => {
      const listeners = new Set();
      return {
        emit: (...args) => [...listeners].map((fn) => fn(...args)),
        api: {
          addListener: (fn) => void listeners.add(fn),
          removeListener: (fn) => void listeners.delete(fn),
          hasListener: (fn) => listeners.has(fn),
          hasListeners: () => listeners.size > 0,
        },
      };
    };
    const incoming = makeEvent();
    bridge.receive((message, request) => {
      let answered = false;
      const reply = (value) => {
        if (answered) return;
        answered = true;
        bridge.reply(request, value);
      };
      let waits = false;
      for (const result of incoming.emit(message, { id }, reply)) {
        if (typeof result?.then === 'function') result.then(reply, () => reply());
        waits ||= result === true || typeof result?.then === 'function';
      }
      if (!waits) reply();
    });
    const runtime = {
      id,
      getURL: (path) => `chrome-extension://${id}/${String(path).replace(/^\//, '')}`,
      onMessage: incoming.api,
      onConnect: makeEvent().api,
      sendMessage(...args) {
        const done = typeof args.at(-1) === 'function' ? args.pop() : null;
        const message = args.length > 1 && args[0] === id ? args[1] : args[0];
        const answer = bridge.send(message);
        if (!done) return answer;
        answer.then(done, (err) => {
          runtime.lastError = { message: String(err?.message || err) };
          try {
            done();
          } finally {
            delete runtime.lastError;
          }
        });
      },
      connect(...args) {
        const info = args.find((a) => a && typeof a === 'object') || {};
        const message = makeEvent();
        const disconnect = makeEvent();
        const port = {
          name: String(info.name || ''),
          onMessage: message.api,
          onDisconnect: disconnect.api,
        };
        const line = bridge.connect(port.name, (kind, value) =>
          kind === 'message' ? message.emit(value, port) : disconnect.emit(port),
        );
        port.postMessage = (value) => line.post(value);
        port.disconnect = () => line.close();
        return port;
      },
    };
    const chrome = globalThis.chrome || {};
    Object.defineProperty(chrome, 'runtime', {
      value: runtime,
      configurable: true,
      enumerable: true,
    });
    if (!globalThis.chrome) globalThis.chrome = chrome;
  }

  const run = ({ number, sources }) => {
    if (number) void webFrame.executeJavaScriptInIsolatedWorld(number, sources);
    else
      for (const { code, url } of sources)
        void webFrame.executeJavaScript(`${code}\n//# sourceURL=${url}`);
  };
  const at = (when) => scripts.filter((s) => s.runAt === when).forEach(run);
  // This early there is not even an <html> element, and scripts for "document_start" count on it.
  if (document.documentElement) at('document_start');
  else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      at('document_start');
    });
    observer.observe(document, { childList: true });
  }
  const ready = () => {
    at('document_end');
    setTimeout(() => at('document_idle'), 0);
  };
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
})();
