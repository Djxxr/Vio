'use strict';

const C = require('./channels.cjs');

function register({ ipcMain, wrapApp, guestWebContentsById, tor }) {
  const translator = () => require('../translate/translator.cjs');
  const page = (event, id) => {
    const wc = guestWebContentsById(id);
    // Tor pages stay out of it: getting a language would go past Tor.
    return wc && wc.hostWebContents === event.sender && !tor.isTorWebContents(wc) ? wc : null;
  };

  ipcMain.handle(
    C.TRANSLATE_DETECT,
    wrapApp((event, id, to) => {
      const wc = page(event, id);
      return wc ? translator().detect(wc, String(to)) : null;
    }),
  );
  ipcMain.handle(
    C.TRANSLATE_START,
    wrapApp((event, id, pair) => {
      const wc = page(event, id);
      if (!wc || !pair) return { ok: false };
      const { sender } = event;
      return translator().start(wc, pair, (state) => {
        if (!sender.isDestroyed()) sender.send(C.TRANSLATE_STATE, { id, ...state });
      });
    }),
  );
  ipcMain.handle(
    C.TRANSLATE_STOP,
    wrapApp(async (event, id) => {
      const wc = page(event, id);
      if (wc) await translator().stop(wc);
      return { ok: true };
    }),
  );
  ipcMain.handle(
    C.TRANSLATE_CANCEL,
    wrapApp((_event, pair) => {
      if (pair) translator().cancelDownload(pair);
      return { ok: true };
    }),
  );
  ipcMain.handle(
    C.TRANSLATE_LIST,
    wrapApp(() => translator().list()),
  );
  ipcMain.handle(
    C.TRANSLATE_REMOVE,
    wrapApp((_event, key) => {
      translator().remove(key);
      return { ok: true };
    }),
  );
}

module.exports = { register };
