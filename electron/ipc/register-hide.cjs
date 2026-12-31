'use strict';

const C = require('./channels.cjs');

function register({ ipcMain, wrapApp, guestWebContentsById, hiddenElements }) {
  const forPage = (fn, otherwise) =>
    wrapApp((event, id, ...args) => {
      const wc = guestWebContentsById(id);
      return wc && wc.hostWebContents === event.sender ? fn(wc, ...args) : otherwise;
    });
  ipcMain.handle(
    C.HIDE_STEER,
    forPage((wc, action, point) => hiddenElements.steer(wc, String(action), point), null),
  );
  ipcMain.handle(
    C.HIDE_TAKE,
    forPage((wc) => hiddenElements.hide(wc), null),
  );
  ipcMain.handle(
    C.HIDE_LIST,
    forPage((wc) => hiddenElements.list(wc.session, wc.getURL()), []),
  );
  ipcMain.handle(
    C.HIDE_REMOVE,
    forPage(async (wc, selector) => {
      hiddenElements.remove(wc.session, wc.getURL(), selector ? String(selector) : '');
      await hiddenElements.apply(wc);
      return hiddenElements.list(wc.session, wc.getURL());
    }, []),
  );
}

module.exports = { register };
