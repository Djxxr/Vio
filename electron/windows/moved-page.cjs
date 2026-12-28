'use strict';

// A tab that goes to another window loads its page again, because Electron cannot hand a live <webview>
// over. What a person would notice comes along: the place in the video and on the page.

const WORLD = 4001;

const READ = `(() => {
  const media = [...document.querySelectorAll('video, audio')]
    .filter((m) => m.currentTime > 1 && Number.isFinite(m.duration))
    .sort((a, b) => Number(a.paused) - Number(b.paused) || b.clientWidth - a.clientWidth)[0];
  return {
    url: location.href,
    top: Math.round(scrollY),
    time: media ? media.currentTime : 0,
    duration: media ? media.duration : 0,
    paused: media ? media.paused : true,
  };
})()`;

const RESTORE = (state) => `(() => {
  const s = ${JSON.stringify(state)};
  const end = Date.now() + 20000;
  let touched = false;
  for (const type of ['wheel', 'keydown', 'pointerdown']) {
    addEventListener(type, () => (touched = true), { once: true, capture: true });
  }
  let scrolled = !s.top;
  let played = !s.time;
  const step = () => {
    if (touched || (scrolled && played) || Date.now() > end) return;
    if (!scrolled && document.documentElement.scrollHeight >= s.top + innerHeight) {
      scrollTo(0, s.top);
      scrolled = true;
    }
    // The same length: an advert before the film is not the film.
    const media = !played && [...document.querySelectorAll('video, audio')]
      .find((m) => m.readyState > 0 && Math.abs(m.duration - s.duration) < 2);
    if (media) {
      media.currentTime = s.time;
      if (s.paused) media.pause();
      played = true;
    }
    setTimeout(step, 250);
  };
  step();
})()`;

/** Where the person was on the page; null when there is nothing to keep. */
async function read(guest) {
  if (!guest || guest.isDestroyed() || !/^https?:/i.test(guest.getURL())) return null;
  const found = await Promise.race([
    guest.executeJavaScriptInIsolatedWorld(WORLD, [{ code: READ }]).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 500, null)),
  ]);
  const number = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  if (!found || typeof found !== 'object') return null;
  const state = {
    url: String(found.url),
    top: number(found.top),
    time: number(found.time),
    duration: number(found.duration),
    paused: found.paused !== false,
  };
  return state.top || state.time ? state : null;
}

/** The next page that opens in this window under that address continues there. */
function restoreIn(win, state) {
  if (!state) return;
  const host = win.webContents;
  const onAttach = (_event, guest) => {
    stop();
    guest.once('dom-ready', () => {
      if (guest.getURL().split('#')[0] !== state.url.split('#')[0]) return;
      void guest
        .executeJavaScriptInIsolatedWorld(WORLD, [{ code: RESTORE(state) }])
        .catch(() => {});
    });
  };
  const timer = setTimeout(() => stop(), 15_000);
  function stop() {
    clearTimeout(timer);
    if (!host.isDestroyed()) host.removeListener('did-attach-webview', onAttach);
  }
  host.on('did-attach-webview', onAttach);
}

/** On Wayland no program knows where its windows are, or where the pointer is outside them. */
const windowsHavePlaces = () =>
  !(
    process.platform === 'linux' &&
    process.env.XDG_SESSION_TYPE === 'wayland' &&
    !process.argv.some((a) => /^--ozone-platform=x11$/.test(a))
  );

/** The window that feels the pointer right after the tab was dropped, and where. */
function windowUnderPointer(windows) {
  return new Promise((resolve) => {
    const stops = [];
    const finish = (found) => {
      clearTimeout(timer);
      stops.forEach((stop) => stop());
      resolve(found);
    };
    const timer = setTimeout(finish, 400, null);
    const { webContents } = require('electron');
    const pages = webContents.getAllWebContents();
    for (const win of windows) {
      const own = [win.webContents, ...pages.filter((p) => p.hostWebContents === win.webContents)];
      for (const wc of own) {
        const onInput = (_event, input) => {
          if (/^mouse(Move|Enter)$/i.test(input.type)) finish({ win, x: Number(input.x) || 0 });
        };
        wc.on('input-event', onInput);
        stops.push(() => !wc.isDestroyed() && wc.removeListener('input-event', onInput));
      }
    }
  });
}

module.exports = { read, restoreIn, windowsHavePlaces, windowUnderPointer };
