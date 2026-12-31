// Tor is one for the whole Vio, but its windows and tabs come and go on their own. This decides when
// nobody is using it any more: only then the connection ends and its session is wiped, so the next
// Tor window starts with nothing of the previous one.

/** One after another: a stop that is still wiping must not undo the start that follows it. */
function inTurn() {
  let last = Promise.resolve();
  return (job) => {
    const run = last.then(job);
    last = run.catch(() => {});
    return run;
  };
}

function createTorUsers({ tor, windowMode, electron = require('electron') }) {
  const { BrowserWindow, webContents, session } = electron;
  const next = inTurn();

  /** `without` is the interface of the window that says it is done with Tor. */
  function used(without) {
    const { partition } = tor.status();
    const windows = BrowserWindow.getAllWindows().some(
      (w) =>
        !w.isDestroyed() && w.webContents !== without && windowMode.getWindowMeta(w).mode === 'tor',
    );
    if (windows || !partition) return windows;
    const torSession = session.fromPartition(partition);
    return webContents.getAllWebContents().some((c) => {
      if (c.isDestroyed() || c.getType() !== 'webview' || c.session !== torSession) return false;
      // The pages of a closed window live a moment longer than the window itself.
      const host = c.hostWebContents;
      return Boolean(host) && !host.isDestroyed?.() && host !== without;
    });
  }

  return {
    start: (opts) => next(() => tor.start(opts)),
    newIdentity: () => next(() => tor.newIdentity()),
    /** The last Tor tab of a window was closed. */
    leave: (sender) =>
      next(() => (used(sender) ? { ...tor.status(), active: false, kept: true } : tor.stop())),
    /** A window is gone, with whatever it had open. */
    windowClosed: () =>
      next(() => (tor.status().active && !used(null) ? tor.stop() : undefined)).catch((err) =>
        console.warn('[tor] after a window', err && err.message),
      ),
  };
}

module.exports = { createTorUsers, inTurn };
