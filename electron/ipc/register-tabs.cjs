'use strict';

const { t: tr } = require('../lib/locale.cjs');

const movedPage = require('../windows/moved-page.cjs');
const tabGhost = require('../windows/tab-ghost.cjs');
const unsaved = require('../windows/unsaved.cjs');
const C = require('./channels.cjs');

function register(deps) {
  const {
    ipcMain,
    wrapApp,
    app,
    BrowserWindow,
    nativeTheme,
    dialog,
    createWindow,
    getMainWindow,
    windowMode,
    appSession,
    guestWebContentsById,
    pip,
    certificate,
    suggestedSaveName,
  } = deps;

  ipcMain.handle(
    C.NEW_WINDOW,
    wrapApp((_e, opts) => {
      const boot =
        opts && typeof opts === 'object' && typeof opts.boot === 'string' ? opts.boot : undefined;
      const restoreTabs =
        opts && typeof opts === 'object' && Array.isArray(opts.restoreTabs)
          ? opts.restoreTabs
          : null;
      createWindow({
        secondary: true,
        boot: boot === 'private' || boot === 'tor' ? boot : undefined,
        restoreTabs,
      });
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.WINDOW_BOOT_GET,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const meta = windowMode.getWindowMeta(win);
      return {
        mode: meta.mode || 'normal',
        partition: meta.partition || null,
        restoreTabs: meta.restoreTabs || null,
        recovered: meta.recovered || null,
        secondary: win !== getMainWindow(),
      };
    }),
  );

  ipcMain.handle(
    C.WINDOW_CLOSING_ACK,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win && !win.isDestroyed()) {
        win.__djxxrClosingAck = true;
        win.destroy();
      }
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.QUIT,
    wrapApp(() => {
      app.quit();
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.WINDOW_TOGGLE_FULLSCREEN,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || win.isDestroyed()) return { ok: false };
      win.setFullScreen(!win.isFullScreen());
      return { ok: true, fullScreen: win.isFullScreen() };
    }),
  );

  ipcMain.handle(
    C.SESSION_LOAD,
    wrapApp(() => appSession.load()),
  );
  ipcMain.handle(
    C.SESSION_STATUS,
    wrapApp(() => appSession.getStatus()),
  );
  ipcMain.handle(
    C.SESSION_SAVE,
    wrapApp((e, snapshot) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      const data = snapshot && typeof snapshot === 'object' ? snapshot : {};
      if (!win || windowMode.getWindowMeta(win).mode !== 'normal') return { ok: false };
      if (win !== getMainWindow()) return appSession.saveSecondary(win.id, data);
      return appSession.saveSnapshot(data);
    }),
  );
  ipcMain.handle(
    C.SESSION_CLEAR,
    wrapApp(() => appSession.clearSession()),
  );
  ipcMain.handle(
    C.SESSION_DISMISS_CRASH,
    wrapApp(() => appSession.dismissCrashOffer()),
  );
  ipcMain.handle(
    C.SESSION_MARK_CLEAN,
    wrapApp(() => appSession.markCleanExit()),
  );
  ipcMain.handle(
    C.SESSION_PUSH_CLOSED_WINDOW,
    wrapApp((_e, tabs) => appSession.pushClosedWindow(tabs)),
  );
  ipcMain.handle(
    C.SESSION_POP_CLOSED_WINDOW,
    wrapApp(() => appSession.popClosedWindow()),
  );
  ipcMain.handle(
    C.SESSION_NAV_HISTORY,
    wrapApp((_e, webContentsId) => {
      try {
        const { webContents } = require('electron');
        const id = Number(webContentsId);
        if (!Number.isFinite(id)) return null;
        const wc = webContents.fromId(id);
        return appSession.readNavHistory(wc);
      } catch {
        return null;
      }
    }),
  );

  ipcMain.handle(
    C.SET_LIGHT_SITES,
    wrapApp((_e, hosts) => {
      require('../windows/light-pages.cjs').setHosts(hosts);
      return { ok: true };
    }),
  );
  ipcMain.handle(
    C.SET_NATIVE_THEME,
    wrapApp((_e, source) => {
      const src =
        source === 'light' || source === 'dark' || source === 'system' ? source : 'system';
      try {
        nativeTheme.themeSource = src;
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }),
  );

  ipcMain.handle(
    C.SET_TITLEBAR,
    wrapApp((e, opts) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win || win.isDestroyed()) return { ok: false };
      const color = typeof opts?.color === 'string' ? opts.color : '#12151c';
      const symbolColor = typeof opts?.symbolColor === 'string' ? opts.symbolColor : '#c8cdd6';
      const height = typeof opts?.height === 'number' ? opts.height : 32;
      try {
        win.setTitleBarOverlay({ color, symbolColor, height });
        win.setBackgroundColor(color);
        return { ok: true, color, symbolColor, height };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }),
  );

  ipcMain.handle(
    C.PICTURE_IN_PICTURE,
    wrapApp(async (_event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      return pip.runPictureInPicture(wc, {
        enterOnly: Boolean(opts && opts.enterOnly),
      });
    }),
  );

  // Tab thumbnails: only guests hosted by the asking window, downscaled, never written to disk.
  // Tab torn off the strip: clean the payload (never trust the renderer blindly).
  function cleanDetachedTab(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!url || url.length > 8192) return null;
    const out = {
      url,
      title: typeof raw.title === 'string' ? raw.title.slice(0, 500) : url,
      favicon:
        typeof raw.favicon === 'string' && raw.favicon.length < 200000 ? raw.favicon : undefined,
      pinned: false,
      ...(raw.second === true ? { second: true } : {}),
    };
    const nh = raw.navHistory;
    if (nh && typeof nh === 'object' && Array.isArray(nh.urlChain)) {
      const urlChain = nh.urlChain
        .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/\.onion\b/i.test(u))
        .slice(0, 50);
      if (urlChain.length > 1) {
        out.navHistory = {
          urlChain,
          index: Math.min(urlChain.length - 1, Math.max(0, Number(nh.index) || 0)),
        };
      }
    }
    return out;
  }

  // Back/forward entries can only be restored on a guest that has not loaded anything yet, so arm a
  // one-shot hook for the next webview attached to the target window.
  function armNavRestore(win, tab) {
    const nav = tab.navHistory;
    if (!win || win.isDestroyed() || !nav) return;
    const wc = win.webContents;
    let timer = null;
    const onAttach = (_e, guest) => {
      wc.removeListener('did-attach-webview', onAttach);
      if (timer) clearTimeout(timer);
      try {
        if (/^tor-/i.test(String((guest.session && guest.session.partitionName) || ''))) return;
        // The webview loads the current page itself right after this, so restore only the entries
        // before it (the current page then lands on top; forward entries are dropped).
        const back = nav.urlChain.slice(0, nav.index);
        if (!back.length) return;
        void guest.navigationHistory
          .restore({ index: back.length - 1, entries: back.map((url) => ({ url, title: '' })) })
          .catch(() => {});
      } catch {}
    };
    wc.on('did-attach-webview', onAttach);
    timer = setTimeout(() => wc.removeListener('did-attach-webview', onAttach), 15000);
  }

  /** Where a tab of this window may go: a private one never leaves its own session. */
  function sameKindWindows(src, kind) {
    const { partition } = windowMode.getWindowMeta(src);
    return BrowserWindow.getAllWindows().filter((w) => {
      if (w === src || w.isDestroyed() || !w.isVisible() || w.isMinimized()) return false;
      if (tabGhost.isGhost(w)) return false;
      const m = windowMode.getWindowMeta(w);
      return m.mode === kind && (kind !== 'private' || m.partition === partition);
    });
  }

  const ownPages = (event, ids) =>
    (Array.isArray(ids) ? ids : [ids])
      .map((id) => guestWebContentsById(id))
      .filter((wc) => wc && wc.hostWebContents === event.sender);
  ipcMain.handle(
    C.TABS_MAY_CLOSE,
    wrapApp((event, ids) =>
      unsaved.mayClose(ownPages(event, ids), BrowserWindow.fromWebContents(event.sender)),
    ),
  );
  ipcMain.handle(
    C.TAB_UNSAVED,
    wrapApp((event, id) => unsaved.objects(ownPages(event, id)[0])),
  );
  ipcMain.handle(
    C.TAB_DRAG,
    wrapApp((event, on) => {
      const src = BrowserWindow.fromWebContents(event.sender);
      if (!src) return;
      let windows;
      if (on === true) {
        windows = sameKindWindows(src, windowMode.getWindowMeta(src).mode);
        movedPage.dragStarted(src, windows);
      } else windows = movedPage.dragEnded(src);
      for (const w of windows) {
        if (!w.isDestroyed()) w.webContents.send(C.TAB_DRAG, on === true);
      }
    }),
  );
  ipcMain.handle(
    C.TAB_DROP,
    wrapApp((event, x) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      movedPage.droppedOn(win, Number.isFinite(x) ? x : 0);
    }),
  );
  ipcMain.handle(
    C.TAB_GHOST,
    wrapApp((event, look) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win && look && typeof look === 'object') tabGhost.show(win, look);
      else tabGhost.hide();
    }),
  );

  ipcMain.handle(
    C.TAB_DETACH,
    wrapApp(async (event, payload) => {
      const src = BrowserWindow.fromWebContents(event.sender);
      if (!src || src.isDestroyed() || !payload || typeof payload !== 'object')
        return { ok: false };
      const tab = cleanDetachedTab(payload.tab);
      if (!tab) return { ok: false };
      const srcMeta = windowMode.getWindowMeta(src);
      const mode = payload.tab && payload.tab.mode;
      const kind = mode === 'tor' ? 'tor' : srcMeta.mode === 'private' ? 'private' : 'normal';
      if (mode === 'private' && kind !== 'private') return { ok: false };
      if (kind === 'tor') delete tab.navHistory;
      const x = Number(payload.screenX);
      const y = Number(payload.screenY);
      const hasPoint = Number.isFinite(x) && Number.isFinite(y);

      const id = kind === 'tor' ? NaN : Number(payload.webContentsId);
      const guest = Number.isInteger(id) ? guestWebContentsById(id) : null;
      const place = guest?.hostWebContents === event.sender ? guest : null;

      if (hasPoint && kind !== 'tor') {
        const candidates = sameKindWindows(src, kind);
        let found = null;
        if (movedPage.windowsHavePlaces()) {
          const win = candidates.find((w) => {
            const b = w.getBounds();
            return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
          });
          if (win) found = { win, x: x - win.getContentBounds().x };
        } else {
          const drop = await movedPage.dropPlace(src);
          if (drop && candidates.includes(drop.win)) found = drop;
        }
        if (found && !found.win.isDestroyed()) {
          const { win } = found;
          const state = await movedPage.read(place);
          armNavRestore(win, tab);
          movedPage.restoreIn(win, state);
          win.webContents.send(C.TAB_RECEIVE, { tab, x: found.x, y: 0 });
          win.focus();
          return { ok: true, moved: true };
        }
      }
      // The only tab of its window: a new window would be the same one again.
      if (payload.last === true) return { ok: false };
      const state = await movedPage.read(place);

      const sb = src.getBounds();
      const win = createWindow({
        secondary: true,
        boot: kind === 'normal' ? undefined : kind,
        partition: kind === 'private' ? srcMeta.partition : undefined,
        restoreTabs: [tab],
        bounds: hasPoint
          ? { x: x - 120, y: y - 16, width: sb.width, height: sb.height }
          : undefined,
      });
      armNavRestore(win, tab);
      movedPage.restoreIn(win, state);
      return { ok: true, moved: false };
    }),
  );

  ipcMain.handle(
    C.TAB_CAPTURE,
    wrapApp(async (event, webContentsId) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc || wc.hostWebContents !== event.sender) return null;
      try {
        const img = await wc.capturePage();
        if (!img || img.isEmpty()) return null;
        const small = img.resize({ width: 320, quality: 'good' });
        return `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`;
      } catch {
        return null;
      }
    }),
  );

  ipcMain.handle(
    C.PRINT,
    wrapApp(async (_event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const silent = Boolean(opts && opts.silent);
      try {
        await new Promise((resolve, reject) => {
          wc.print({ silent, printBackground: true }, (success, failureReason) => {
            if (success) resolve(true);
            else reject(new Error(failureReason || 'print-failed'));
          });
        });
        return { ok: true, silent };
      } catch (err) {
        try {
          wc.print({ silent, printBackground: true });
          return { ok: true, mode: 'fire', silent };
        } catch (e2) {
          return { ok: false, error: String(err?.message || e2?.message || err) };
        }
      }
    }),
  );

  ipcMain.handle(
    C.SAVE_PAGE,
    wrapApp(async (event, webContentsId) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const suggested = suggestedSaveName(wc, 'html');
      const dlg = await dialog.showSaveDialog(parent || undefined, {
        title: tr('main.savePage'),
        defaultPath: suggested,
        filters: [
          { name: tr('menu.filterWebPage'), extensions: ['html', 'htm'] },
          { name: tr('menu.filterAllFiles'), extensions: ['*'] },
        ],
      });
      if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
      const { filePath } = dlg;
      try {
        await wc.savePage(filePath, 'HTMLComplete');
        return { ok: true, filePath };
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    }),
  );

  ipcMain.handle(
    C.PRINT_TO_PDF,
    wrapApp(async (event, webContentsId) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const suggested = suggestedSaveName(wc, 'pdf');
      const dlg = await dialog.showSaveDialog(parent || undefined, {
        title: tr('main.savePdf'),
        defaultPath: suggested,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
      const { filePath } = dlg;
      try {
        const data = await wc.printToPDF({ printBackground: true });
        const fs = require('node:fs');
        fs.writeFileSync(filePath, data);
        return { ok: true, filePath, bytes: data.length };
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    }),
  );

  ipcMain.handle(
    C.CERTIFICATE_RESPOND,
    wrapApp((_e, webContentsId, proceed, rememberHost) => {
      return certificate.respond(webContentsId, Boolean(proceed), Boolean(rememberHost));
    }),
  );
}

module.exports = { register };
