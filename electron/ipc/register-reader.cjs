'use strict';

const C = require('./channels.cjs');

function register({ ipcMain, wrapApp, guestWebContentsById }) {
  const reader = () => require('../reader/reader.cjs');
  const forPage = (fn, otherwise) =>
    wrapApp(async (event, id, ...args) => {
      const wc = guestWebContentsById(id);
      if (!wc || wc.hostWebContents !== event.sender) return otherwise;
      return fn(wc, ...args).catch(() => otherwise);
    });
  ipcMain.handle(
    C.READER_CHECK,
    forPage((wc) => reader().check(wc), false),
  );
  ipcMain.handle(
    C.READER_ARTICLE,
    forPage((wc) => reader().article(wc), null),
  );
  ipcMain.handle(
    C.READER_IMAGE,
    forPage((wc, url) => reader().image(wc, String(url)), null),
  );
}

module.exports = { register };
