'use strict';

const { hostOf } = require('../lib/site.cjs');

/** Sites that look broken in the dark: they are told that the light look is wanted. */
let hosts = new Set();
const guests = new Set();
const light = new WeakSet();

async function apply(wc, url) {
  const wanted = hosts.has(hostOf(url));
  if (wc.isDestroyed() || wanted === light.has(wc)) return;
  if (wanted) light.add(wc);
  else light.delete(wc);
  const dbg = wc.debugger;
  try {
    // Never detached: the user agent of the tab is set through the same connection.
    if (!dbg.isAttached()) dbg.attach('1.3');
    const features = wanted ? [{ name: 'prefers-color-scheme', value: 'light' }] : [];
    await dbg.sendCommand('Emulation.setEmulatedMedia', { features });
  } catch (err) {
    light.delete(wc);
    console.warn('[light-pages]', err && err.message);
  }
}

function attach(wc) {
  guests.add(wc);
  wc.once('destroyed', () => guests.delete(wc));
  wc.on('did-start-navigation', (d) => {
    if (d?.isMainFrame && !d.isSameDocument) void apply(wc, d.url);
  });
}

function setHosts(list) {
  hosts = new Set((Array.isArray(list) ? list : []).map(String));
  for (const wc of guests) if (!wc.isDestroyed()) void apply(wc, wc.getURL());
}

/** The connection was closed by someone else, and the wish for the light look went with it. */
function again(wc) {
  if (!light.delete(wc)) return;
  void apply(wc, wc.getURL());
}

module.exports = { attach, setHosts, again };
