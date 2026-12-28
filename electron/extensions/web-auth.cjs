'use strict';

const { BrowserWindow } = require('electron');

// chrome.identity.launchWebAuthFlow: the sign-in page of a service in a window of its own. The service
// ends on an address made for this extension, which never loads: the extension gets it instead.

const HIDDEN_LIMIT_MS = 30_000;
const redirectBase = (id) => `https://${id}.chromiumapp.org/`;

function register({ handle, ses, parentWindow }) {
  handle(
    'identity.launchWebAuthFlow',
    ({ extension }, { url, interactive = false } = {}) => {
      if (!URL.canParse(url) || !/^https:$/.test(new URL(url).protocol))
        throw new Error('Authorization page could not be loaded.');
      const back = redirectBase(extension.id);
      return new Promise((resolve, reject) => {
        const parent = parentWindow();
        const win = new BrowserWindow({
          width: 520,
          height: 720,
          show: interactive === true,
          parent: parent || undefined,
          autoHideMenuBar: true,
          webPreferences: {
            session: ses,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        });
        const wc = win.webContents;
        let over = false;
        const finish = (value, error) => {
          if (over) return;
          over = true;
          clearTimeout(limit);
          if (error) reject(new Error(error));
          else resolve(value);
          setImmediate(() => !win.isDestroyed() && win.destroy());
        };
        const limit = interactive
          ? 0
          : setTimeout(() => finish(null, 'User interaction required.'), HIDDEN_LIMIT_MS);
        const watch = (event) => {
          if (event.url.startsWith(back)) {
            event.preventDefault();
            if (event.isMainFrame !== false) finish(event.url);
          } else if (!/^(https?|about):/i.test(event.url)) event.preventDefault();
        };
        wc.on('will-redirect', watch);
        wc.on('will-navigate', watch);
        wc.setWindowOpenHandler(({ url: next }) => {
          if (/^https:/i.test(next)) void wc.loadURL(next).catch(() => {});
          return { action: 'deny' };
        });
        // The user sees whose page asks for the password.
        const title = () => {
          if (!win.isDestroyed() && URL.canParse(wc.getURL()))
            win.setTitle(new URL(wc.getURL()).host);
        };
        win.on('page-title-updated', (event) => event.preventDefault());
        wc.on('did-navigate', title);
        wc.on('did-finish-load', () => {
          if (!interactive) finish(null, 'User interaction required.');
        });
        win.once('closed', () => finish(null, 'The user did not approve access.'));
        wc.loadURL(url).catch((err) => {
          if (err?.code !== 'ERR_ABORTED') finish(null, 'Authorization page could not be loaded.');
        });
      });
    },
    { permission: 'identity' },
  );
}

module.exports = { register, redirectBase };
