const { contextBridge, ipcRenderer } = require('electron');

const bootArg = process.argv.find((arg) => arg.startsWith('--djxxr-boot='));

contextBridge.exposeInMainWorld('shell', {
  // Known before the first frame: a Tor window must not start as an ordinary one.
  windowKind: bootArg ? bootArg.slice('--djxxr-boot='.length) : 'normal',
  platform: () => ipcRenderer.invoke('shell:platform'),
  debugMouse: process.env.DJXXR_DEBUG_MOUSE === '1' || process.env.DJXXR_DEBUG_MOUSE === 'true',
  appInfo: () => ipcRenderer.invoke('shell:app-info'),
  openUserData: () => ipcRenderer.invoke('shell:open-user-data'),
  openLogsFolder: () => ipcRenderer.invoke('shell:open-logs-folder'),
  newWindow: (opts) => ipcRenderer.invoke('shell:new-window', opts || {}),
  getWindowBoot: () => ipcRenderer.invoke('shell:window-boot-get'),
  windowClosingAck: () => ipcRenderer.invoke('shell:window-closing-ack'),
  onWindowBoot: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:window-boot', handler);
    return () => ipcRenderer.removeListener('shell:window-boot', handler);
  },
  onWindowClosing: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('shell:window-closing', handler);
    return () => ipcRenderer.removeListener('shell:window-closing', handler);
  },
  quitApp: () => ipcRenderer.invoke('shell:quit'),
  windowToggleFullscreen: () => ipcRenderer.invoke('shell:window-toggle-fullscreen'),
  torStart: (opts) => ipcRenderer.invoke('shell:tor-start', opts || {}),
  torStop: () => ipcRenderer.invoke('shell:tor-stop'),
  torStatus: () => ipcRenderer.invoke('shell:tor-status'),
  torRefresh: () => ipcRenderer.invoke('shell:tor-refresh'),
  torNewIdentity: () => ipcRenderer.invoke('shell:tor-new-identity'),
  torCircuit: () => ipcRenderer.invoke('shell:tor-circuit'),
  torBridges: (next) => ipcRenderer.invoke('shell:tor-bridges', next),
  torSelftest: (proxyUrl) => ipcRenderer.invoke('shell:tor-selftest', proxyUrl),
  torDaemonAutostart: (enabled) => ipcRenderer.invoke('shell:tor-daemon-autostart', enabled),
  torDaemonStatus: () => ipcRenderer.invoke('shell:tor-daemon-status'),
  onTorProgress: (cb) => {
    const handler = (_e, ev) => cb(ev);
    ipcRenderer.on('shell:tor-progress', handler);
    return () => ipcRenderer.removeListener('shell:tor-progress', handler);
  },
  privacyConfig: (next) => ipcRenderer.invoke('shell:privacy-config', next || {}),
  privacyExceptionAdd: (host) => ipcRenderer.invoke('shell:privacy-exception-add', host),
  privacyExceptionRemove: (host) => ipcRenderer.invoke('shell:privacy-exception-remove', host),
  privacyBlocked: (webContentsId) => ipcRenderer.invoke('shell:privacy-blocked', webContentsId),
  faviconCacheGet: (pageUrl) => ipcRenderer.invoke('shell:favicon-cache-get', pageUrl),
  faviconCachePut: (pageUrl, faviconUrl) => ipcRenderer.invoke('shell:favicon-cache-put', pageUrl, faviconUrl),
  historyConfig: (next) => ipcRenderer.invoke('shell:history-config', next || {}),
  historyStatus: () => ipcRenderer.invoke('shell:history-status'),
  historyRecordVisit: (opts) => ipcRenderer.invoke('shell:history-record-visit', opts || {}),
  historyRecordQuery: (q, opts) => ipcRenderer.invoke('shell:history-record-query', q, opts || {}),
  historyImportQueries: (items) => ipcRenderer.invoke('shell:history-import-queries', items || []),
  historySuggest: (q, opts) => ipcRenderer.invoke('shell:history-suggest', q, opts || {}),
  linkPreviewRegister: (webContentsId) =>
    ipcRenderer.invoke('shell:link-preview-register', webContentsId),
  linkPreviewUnregister: (webContentsId) =>
    ipcRenderer.invoke('shell:link-preview-unregister', webContentsId),
  historyList: (opts) => ipcRenderer.invoke('shell:history-list', opts || {}),
  historyDelete: (id) => ipcRenderer.invoke('shell:history-delete', id),
  historyDeleteDomain: (host) => ipcRenderer.invoke('shell:history-delete-domain', host),
  historyClear: (opts) => ipcRenderer.invoke('shell:history-clear', opts || { range: 'all' }),
  historyRemoveQuery: (q) => ipcRenderer.invoke('shell:history-remove-query', q),
  spellcheckConfig: (next) => ipcRenderer.invoke('shell:spellcheck-config', next || {}),
  sessionLoad: () => ipcRenderer.invoke('shell:session-load'),
  sessionStatus: () => ipcRenderer.invoke('shell:session-status'),
  secondAccountClear: () => ipcRenderer.invoke('shell:second-account-clear'),
  translateDetect: (id, to) => ipcRenderer.invoke('shell:translate-detect', id, to),
  translateStart: (id, pair) => ipcRenderer.invoke('shell:translate-start', id, pair),
  translateStop: (id) => ipcRenderer.invoke('shell:translate-stop', id),
  translateCancel: (pair) => ipcRenderer.invoke('shell:translate-cancel', pair),
  translateList: () => ipcRenderer.invoke('shell:translate-list'),
  translateRemove: (key) => ipcRenderer.invoke('shell:translate-remove', key),
  forgetReport: (sites) => ipcRenderer.invoke('shell:forget-report', sites),
  forgetKeep: (site) => ipcRenderer.invoke('shell:forget-keep', site),
  siteName: (url) => ipcRenderer.invoke('shell:site-name', url),
  onForgetSoon: (cb) => {
    const handler = (_e, site) => cb(site);
    ipcRenderer.on('shell:forget-soon', handler);
    return () => ipcRenderer.removeListener('shell:forget-soon', handler);
  },
  hideSteer: (webContentsId, action, point) =>
    ipcRenderer.invoke('shell:hide-steer', webContentsId, action, point),
  hideTake: (webContentsId) => ipcRenderer.invoke('shell:hide-take', webContentsId),
  hideList: (webContentsId) => ipcRenderer.invoke('shell:hide-list', webContentsId),
  hideRemove: (webContentsId, selector) =>
    ipcRenderer.invoke('shell:hide-remove', webContentsId, selector),
  onHideElement: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:hide-element', handler);
    return () => ipcRenderer.removeListener('shell:hide-element', handler);
  },
  readerCheck: (webContentsId) => ipcRenderer.invoke('shell:reader-check', webContentsId),
  readerArticle: (webContentsId) => ipcRenderer.invoke('shell:reader-article', webContentsId),
  readerImage: (webContentsId, url) =>
    ipcRenderer.invoke('shell:reader-image', webContentsId, url),
  onTranslateState: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:translate-state', handler);
    return () => ipcRenderer.removeListener('shell:translate-state', handler);
  },
  pageShotTake: (id, whole) => ipcRenderer.invoke('shell:page-shot-take', id, whole),
  pageShotCopy: (png) => ipcRenderer.invoke('shell:page-shot-copy', png),
  pageShotSave: (png, name) => ipcRenderer.invoke('shell:page-shot-save', png, name),
  onPageShotProgress: (cb) => {
    const handler = (_e, part) => cb(part);
    ipcRenderer.on('shell:page-shot-progress', handler);
    return () => ipcRenderer.removeListener('shell:page-shot-progress', handler);
  },
  mediaDevicesGet: () => ipcRenderer.invoke('shell:media-devices-get'),
  mediaDevicesSet: (chosen) => ipcRenderer.invoke('shell:media-devices-set', chosen),
  copyCreate: (what) => ipcRenderer.invoke('shell:copy-create', what),
  copyPick: () => ipcRenderer.invoke('shell:copy-pick'),
  copyUnlock: (password) => ipcRenderer.invoke('shell:copy-unlock', password),
  copyRestore: (want, settings) => ipcRenderer.invoke('shell:copy-restore', want, settings),
  copyCanUndo: () => ipcRenderer.invoke('shell:copy-can-undo'),
  copyUndo: () => ipcRenderer.invoke('shell:copy-undo'),
  sessionSave: (snapshot) => ipcRenderer.invoke('shell:session-save', snapshot || {}),
  sessionClear: () => ipcRenderer.invoke('shell:session-clear'),
  sessionDismissCrash: () => ipcRenderer.invoke('shell:session-dismiss-crash'),
  sessionMarkClean: () => ipcRenderer.invoke('shell:session-mark-clean'),
  sessionPushClosedWindow: (tabs) => ipcRenderer.invoke('shell:session-push-closed-window', tabs),
  sessionPopClosedWindow: () => ipcRenderer.invoke('shell:session-pop-closed-window'),
  sessionNavHistory: (webContentsId) => ipcRenderer.invoke('shell:session-nav-history', webContentsId),
  downloadsPickFolder: () => ipcRenderer.invoke('shell:downloads-pick-folder'),
  downloadsList: () => ipcRenderer.invoke('shell:downloads-list'),
  downloadsConfig: (next) => ipcRenderer.invoke('shell:downloads-config', next),
  downloadsPause: (id) => ipcRenderer.invoke('shell:downloads-pause', id),
  downloadsResume: (id) => ipcRenderer.invoke('shell:downloads-resume', id),
  downloadsCancel: (id) => ipcRenderer.invoke('shell:downloads-cancel', id),
  downloadsRemove: (id) => ipcRenderer.invoke('shell:downloads-remove', id),
  downloadsClear: () => ipcRenderer.invoke('shell:downloads-clear'),
  downloadsOpen: (id) => ipcRenderer.invoke('shell:downloads-open', id),
  downloadsShow: (id) => ipcRenderer.invoke('shell:downloads-show', id),
  downloadsTrash: (id) => ipcRenderer.invoke('shell:downloads-trash', id),
  downloadsIcon: (id) => ipcRenderer.invoke('shell:downloads-icon', id),
  downloadsDrag: (id) => ipcRenderer.invoke('shell:downloads-drag', id),
  onDownloadsChanged: (cb) => {
    const handler = (_e, list) => cb(list);
    ipcRenderer.on('shell:downloads-changed', handler);
    return () => ipcRenderer.removeListener('shell:downloads-changed', handler);
  },
  onDownloadsOnly: (cb) => {
    const handler = (_e, webContentsId) => cb(webContentsId);
    ipcRenderer.on('shell:downloads-only', handler);
    return () => ipcRenderer.removeListener('shell:downloads-only', handler);
  },
  defaultBrowserStatus: () => ipcRenderer.invoke('shell:default-browser-status'),
  defaultBrowserSet: () => ipcRenderer.invoke('shell:default-browser-set'),
  onScreenAsk: (cb) => {
    const handler = (_e, msg) => cb(msg);
    ipcRenderer.on('shell:screen-ask', handler);
    return () => ipcRenderer.removeListener('shell:screen-ask', handler);
  },
  screenRespond: (askId, choice) => ipcRenderer.invoke('shell:screen-respond', askId, choice),
  launchUrls: (listens) => ipcRenderer.invoke('shell:launch-url', listens === true),
  browserImportList: () => ipcRenderer.invoke('shell:browser-import-list'),
  browserImportRun: (id, what) => ipcRenderer.invoke('shell:browser-import-run', id, what),
  bookmarksSaveExport: (html) => ipcRenderer.invoke('shell:bookmarks-save-export', html),
  bookmarksGet: () => ipcRenderer.invoke('shell:bookmarks-get'),
  bookmarksReplace: (payload) => ipcRenderer.invoke('shell:bookmarks-replace', payload),
  onBookmarksChanged: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:bookmarks-changed', handler);
    return () => ipcRenderer.removeListener('shell:bookmarks-changed', handler);
  },
  bookmarksMigrate: (payload) => ipcRenderer.invoke('shell:bookmarks-migrate', payload),
  searchSuggest: (q) => ipcRenderer.invoke('shell:search-suggest', q),
  weatherFetch: (opts) => ipcRenderer.invoke('shell:weather-fetch', opts || {}),
  weatherSuggest: (opts) => ipcRenderer.invoke('shell:weather-suggest', opts || {}),
  homeBgPick: () => ipcRenderer.invoke('shell:home-bg-pick'),
  homeBgClear: () => ipcRenderer.invoke('shell:home-bg-clear'),
  notesList: (opts) => ipcRenderer.invoke('shell:notes-list', opts || {}),
  notesCreate: (opts) => ipcRenderer.invoke('shell:notes-create', opts || {}),
  notesUpdate: (id, patch) => ipcRenderer.invoke('shell:notes-update', id, patch || {}),
  notesDelete: (id) => ipcRenderer.invoke('shell:notes-delete', id),
  notesMigrateLegacy: (text) => ipcRenderer.invoke('shell:notes-migrate-legacy', text),
  tabArchiveList: () => ipcRenderer.invoke('shell:tab-archive-list'),
  tabArchiveAdd: (entry) => ipcRenderer.invoke('shell:tab-archive-add', entry || {}),
  tabArchiveRemove: (id) => ipcRenderer.invoke('shell:tab-archive-remove', id),
  tabArchiveClear: () => ipcRenderer.invoke('shell:tab-archive-clear'),
  extensionsLoaded: () => ipcRenderer.invoke('shell:extensions-loaded'),
  extensionsList: () => ipcRenderer.invoke('shell:extensions-list'),
  extensionsInstallFolder: () => ipcRenderer.invoke('shell:extensions-install-folder'),
  extensionsInstallStore: (input) => ipcRenderer.invoke('shell:extensions-install-store', input),
  extensionsInstallRespond: (askId, allow) =>
    ipcRenderer.invoke('shell:extensions-install-respond', askId, allow),
  extensionsSetEnabled: (id, enabled) => ipcRenderer.invoke('shell:extensions-set-enabled', id, enabled),
  extensionsSetPinned: (id, pinned) => ipcRenderer.invoke('shell:extensions-set-pinned', id, pinned),
  extensionsRemove: (id) => ipcRenderer.invoke('shell:extensions-remove', id),
  extensionsUpdate: (id, accept) => ipcRenderer.invoke('shell:extensions-update', id, accept),
  extensionsOpenAction: (id, opts) => ipcRenderer.invoke('shell:extensions-open-action', id, opts),
  extensionsOpenOptions: (id) => ipcRenderer.invoke('shell:extensions-open-options', id),
  onExtensionsInstallAsk: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-install-ask', handler);
    return () => ipcRenderer.removeListener('shell:extensions-install-ask', handler);
  },
  onHttpsWarn: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:https-warn', handler);
    return () => ipcRenderer.removeListener('shell:https-warn', handler);
  },
  adblockConfig: (next) => ipcRenderer.invoke('shell:adblock-config', next),
  adblockStatus: () => ipcRenderer.invoke('shell:adblock-status'),
  adblockCosmetic: () => ipcRenderer.invoke('shell:adblock-cosmetic'),
  adblockPageScript: (pageUrl) => ipcRenderer.invoke('shell:adblock-page-script', pageUrl),
  adblockClearStats: () => ipcRenderer.invoke('shell:adblock-clear-stats'),
  adblockUpdateLists: () => ipcRenderer.invoke('shell:adblock-update-lists'),
  perfBoot: (next) => ipcRenderer.invoke('shell:perf-boot', next),
  perfApplySession: (opts) => ipcRenderer.invoke('shell:perf-apply-session', opts),
  clearSiteData: () => ipcRenderer.invoke('shell:clear-site-data'),
  perfClearCache: () => ipcRenderer.invoke('shell:perf-clear-cache'),
  perfGraphics: () => ipcRenderer.invoke('shell:perf-graphics'),
  perfMemory: () => ipcRenderer.invoke('shell:perf-memory'),
  setTitleBar: (opts) => ipcRenderer.invoke('shell:set-titlebar', opts),
  setLightSites: (hosts) => ipcRenderer.invoke('shell:set-light-sites', hosts),
  setNativeTheme: (source) => ipcRenderer.invoke('shell:set-native-theme', source),
  setUiLocale: (locale) => ipcRenderer.invoke('shell:set-ui-locale', locale),
  passwordsStatus: () => ipcRenderer.invoke('shell:passwords-status'),
  passwordsSetup: (master, remember) => ipcRenderer.invoke('shell:passwords-setup', master, remember),
  passwordsUnlock: (master, remember) => ipcRenderer.invoke('shell:passwords-unlock', master, remember),
  passwordsLock: () => ipcRenderer.invoke('shell:passwords-lock'),
  passwordsList: (q) => ipcRenderer.invoke('shell:passwords-list', q),
  passwordsGet: (id) => ipcRenderer.invoke('shell:passwords-get', id),
  passwordsFind: (pageUrl) => ipcRenderer.invoke('shell:passwords-find', pageUrl),
  passwordsAutofill: (id, pageUrl, opts) => ipcRenderer.invoke('shell:passwords-autofill', id, pageUrl, opts),
  passwordsAdd: (entry) => ipcRenderer.invoke('shell:passwords-add', entry),
  passwordsUpdate: (id, patch) => ipcRenderer.invoke('shell:passwords-update', id, patch),
  passwordsRemove: (id) => ipcRenderer.invoke('shell:passwords-remove', id),
  passwordsNeverAdd: (origin) => ipcRenderer.invoke('shell:passwords-never-add', origin),
  passwordsNeverList: () => ipcRenderer.invoke('shell:passwords-never-list'),
  passwordsNeverRemove: (origin) => ipcRenderer.invoke('shell:passwords-never-remove', origin),
  passwordsShouldSave: (pageUrl, username, password) =>
    ipcRenderer.invoke('shell:passwords-should-save', pageUrl, username, password),
  passwordsConfirmSave: (token, edits) => ipcRenderer.invoke('shell:passwords-confirm-save', token, edits),
  passwordsDismissSave: (token) => ipcRenderer.invoke('shell:passwords-dismiss-save', token),
  passwordsGenerate: (opts) => ipcRenderer.invoke('shell:passwords-generate', opts),
  passwordsStrength: (pw, hints) => ipcRenderer.invoke('shell:passwords-strength', pw, hints),
  passwordsTotp: (id) => ipcRenderer.invoke('shell:passwords-totp', id),
  passwordsCopy: (id) => ipcRenderer.invoke('shell:passwords-copy', id),
  passwordsCopyText: (text) => ipcRenderer.invoke('shell:passwords-copy-text', text),
  passwordsAudit: () => ipcRenderer.invoke('shell:passwords-audit'),
  passwordsLeaks: () => ipcRenderer.invoke('shell:passwords-leaks'),
  passwordsExport: (master) => ipcRenderer.invoke('shell:passwords-export', master),
  passwordsImport: (csv) => ipcRenderer.invoke('shell:passwords-import', csv),
  passwordsChangeMaster: (oldPw, newPw) => ipcRenderer.invoke('shell:passwords-change-master', oldPw, newPw),
  passwordsConfirmMaster: (master) => ipcRenderer.invoke('shell:passwords-confirm-master', master),
  passwordsRemember: (on) => ipcRenderer.invoke('shell:passwords-remember', on),
  passwordsReset: () => ipcRenderer.invoke('shell:passwords-reset'),
  passwordsIdle: (n) => ipcRenderer.invoke('shell:passwords-idle', n),
  metricsSubscribe: () => ipcRenderer.invoke('shell:metrics-subscribe'),
  metricsUnsubscribe: () => ipcRenderer.invoke('shell:metrics-unsubscribe'),
  metricsSubscribeLive: () => ipcRenderer.invoke('shell:metrics-subscribe-live'),
  metricsUnsubscribeLive: () => ipcRenderer.invoke('shell:metrics-unsubscribe-live'),
  metricsSubscribeDiscard: () => ipcRenderer.invoke('shell:metrics-subscribe-discard'),
  metricsUnsubscribeDiscard: () => ipcRenderer.invoke('shell:metrics-unsubscribe-discard'),
  metricsSetGuests: (list) => ipcRenderer.invoke('shell:metrics-set-guests', list),
  metricsLowPower: (on) => ipcRenderer.invoke('shell:metrics-low-power', on),
  metricsSnapshot: () => ipcRenderer.invoke('shell:metrics-snapshot'),
  permissionsList: () => ipcRenderer.invoke('shell:permissions-list'),
  permissionsRevoke: (origin, permission) => ipcRenderer.invoke('shell:permissions-revoke', origin, permission),
  permissionsRespond: (askId, allow, remember, origin, permission) =>
    ipcRenderer.invoke('shell:permissions-respond', askId, allow, remember, origin, permission),
  onAdblockBlocked: (cb) => {
    const handler = (_e, n) => cb(n);
    ipcRenderer.on('shell:adblock-blocked', handler);
    return () => ipcRenderer.removeListener('shell:adblock-blocked', handler);
  },
  onServicesReady: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:services-ready', handler);
    return () => ipcRenderer.removeListener('shell:services-ready', handler);
  },
  onOpenUrl: (cb) => {
    const handler = (_e, payload) => {
      if (typeof payload === 'string') cb({ url: payload, tor: false });
      else if (payload && typeof payload === 'object' && typeof payload.url === 'string') {
        cb({
          url: payload.url,
          tor: Boolean(payload.tor),
          private: Boolean(payload.private),
          background: Boolean(payload.background),
          beside: Boolean(payload.beside),
          window: Boolean(payload.window),
          second: Boolean(payload.second),
        });
      }
    };
    ipcRenderer.on('shell:open-url', handler);
    return () => ipcRenderer.removeListener('shell:open-url', handler);
  },
  onPopupBlocked: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:popup-blocked', handler);
    return () => ipcRenderer.removeListener('shell:popup-blocked', handler);
  },
  popupAllow: (origin) => ipcRenderer.invoke('shell:popup-allow', origin),
  popupOpenAllowed: (url, webContentsId) =>
    ipcRenderer.invoke('shell:popup-open-allowed', url, webContentsId),
  onContextAction: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:context-action', handler);
    return () => ipcRenderer.removeListener('shell:context-action', handler);
  },
  setDevtoolsEnabled: (enabled) => ipcRenderer.invoke('shell:set-devtools-enabled', enabled),
  setShortcutTrap: (enabled) => ipcRenderer.invoke('shell:set-shortcut-trap', enabled),
  onShortcut: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:shortcut', handler);
    return () => ipcRenderer.removeListener('shell:shortcut', handler);
  },
  onGuestKey: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:guest-key', handler);
    return () => ipcRenderer.removeListener('shell:guest-key', handler);
  },
  onBrowserNav: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:browser-nav', handler);
    return () => ipcRenderer.removeListener('shell:browser-nav', handler);
  },
  onPasswordsLocked: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('shell:passwords-locked', handler);
    return () => ipcRenderer.removeListener('shell:passwords-locked', handler);
  },
  onMetrics: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:metrics', handler);
    return () => ipcRenderer.removeListener('shell:metrics', handler);
  },
  onPageMenu: (cb) => {
    const handler = (_e, menu) => cb(menu);
    ipcRenderer.on('shell:page-menu', handler);
    return () => ipcRenderer.removeListener('shell:page-menu', handler);
  },
  pageMenuRun: (token, path, offset) =>
    ipcRenderer.invoke('shell:page-menu-run', token, path, offset),
  siteInfo: (webContentsId) => ipcRenderer.invoke('shell:site-info', webContentsId),
  siteSetPermission: (webContentsId, name, allow) =>
    ipcRenderer.invoke('shell:site-set-permission', webContentsId, name, allow),
  siteClearData: (webContentsId) => ipcRenderer.invoke('shell:site-clear-data', webContentsId),
  loginStartGet: () => ipcRenderer.invoke('shell:login-start-get'),
  loginStartSet: (on) => ipcRenderer.invoke('shell:login-start-set', on === true),
  onPageState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('shell:page-state', handler);
    return () => ipcRenderer.removeListener('shell:page-state', handler);
  },
  onPageZoom: (cb) => {
    const handler = (_e, zoom) => cb(zoom);
    ipcRenderer.on('shell:page-zoom', handler);
    return () => ipcRenderer.removeListener('shell:page-zoom', handler);
  },
  onLoginAsk: (cb) => {
    const handler = (_e, ask) => cb(ask);
    ipcRenderer.on('shell:login-ask', handler);
    return () => ipcRenderer.removeListener('shell:login-ask', handler);
  },
  loginRespond: (askId, answer) => ipcRenderer.invoke('shell:login-respond', askId, answer),
  onPermissionAsk: (cb) => {
    const handler = (_e, req) => cb(req);
    ipcRenderer.on('shell:permission-ask', handler);
    return () => ipcRenderer.removeListener('shell:permission-ask', handler);
  },
  pictureInPicture: (webContentsId, opts) =>
    ipcRenderer.invoke('shell:picture-in-picture', webContentsId, opts || {}),
  savePage: (webContentsId) => ipcRenderer.invoke('shell:save-page', webContentsId),
  printToPdf: (webContentsId) => ipcRenderer.invoke('shell:print-to-pdf', webContentsId),
  printPage: (webContentsId, opts) => ipcRenderer.invoke('shell:print', webContentsId, opts || {}),
  // Small JPEG of a guest tab (hover preview / Ctrl+Tab); kept only in renderer memory.
  tabCapture: (webContentsId) => ipcRenderer.invoke('shell:tab-capture', webContentsId),
  /** Wayland: windows do not know where they are, so a tab is dragged by the system. */
  systemTabDrag: process.argv.includes('--vio-system-tab-drag'),
  tabDrag: (on) => ipcRenderer.invoke('shell:tab-drag', on === true),
  /** Asks the person when one of these pages has changes that were not saved. */
  tabsMayClose: (ids) => ipcRenderer.invoke('shell:tabs-may-close', ids),
  tabUnsaved: (id) => ipcRenderer.invoke('shell:tab-unsaved', id),
  tabDrop: (x) => ipcRenderer.invoke('shell:tab-drop', Number(x)),
  tabGhost: (look) => ipcRenderer.invoke('shell:tab-ghost', look || null),
  onTabDrag: (cb) => {
    const handler = (_e, on) => cb(on === true);
    ipcRenderer.on('shell:tab-drag', handler);
    return () => ipcRenderer.removeListener('shell:tab-drag', handler);
  },
  tabDetach: (payload) => ipcRenderer.invoke('shell:tab-detach', payload),
  onTabReceive: (cb) => {
    const handler = (_e, payload) => cb(payload || {});
    ipcRenderer.on('shell:tab-receive', handler);
    return () => ipcRenderer.removeListener('shell:tab-receive', handler);
  },
  certificateRespond: (webContentsId, proceed, rememberHost) =>
    ipcRenderer.invoke('shell:certificate-respond', webContentsId, proceed, rememberHost),
  onCertificateError: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:certificate-error', handler);
    return () => ipcRenderer.removeListener('shell:certificate-error', handler);
  },
  extensionsSelectTab: (webContentsId) =>
    ipcRenderer.invoke('shell:extensions-select-tab', webContentsId),
  onExtensionsChanged: (cb) => {
    const handler = (_e, added) => cb(added || '');
    ipcRenderer.on('shell:extensions-changed', handler);
    return () => ipcRenderer.removeListener('shell:extensions-changed', handler);
  },
  extensionsSetSites: (id, sites) => ipcRenderer.invoke('shell:extensions-set-sites', id, sites),
  extensionsSetShortcut: (id, name, shortcut) =>
    ipcRenderer.invoke('shell:extensions-set-shortcut', id, name, shortcut),
  extensionsTabOrder: (ids, groups, pinned) =>
    ipcRenderer.invoke('shell:extensions-tab-order', ids, groups, pinned),
  extensionsPanelShown: (panel) => ipcRenderer.invoke('shell:extensions-panel-shown', panel),
  extensionsPanelClosed: (id, tabId) =>
    ipcRenderer.invoke('shell:extensions-panel-closed', id, tabId),
  extensionsStopDebug: (webContentsId) =>
    ipcRenderer.invoke('shell:extensions-stop-debug', webContentsId),
  extensionsGuardPause: (webContentsId, on) =>
    ipcRenderer.invoke('shell:extensions-guard-pause', webContentsId, on),
  extensionsGuardAnswer: (askId, said) =>
    ipcRenderer.invoke('shell:extensions-guard-answer', askId, said),
  extensionsGuardInfo: (id) => ipcRenderer.invoke('shell:extensions-guard-info', id),
  extensionsGuardForget: (id, site) =>
    ipcRenderer.invoke('shell:extensions-guard-forget', id, site),
  onExtensionsGuardAsk: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-guard-ask', handler);
    return () => ipcRenderer.removeListener('shell:extensions-guard-ask', handler);
  },
  onExtensionsTabAction: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-tab-action', handler);
    return () => ipcRenderer.removeListener('shell:extensions-tab-action', handler);
  },
  onExtensionsPanel: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-panel', handler);
    return () => ipcRenderer.removeListener('shell:extensions-panel', handler);
  },
  onExtensionsActivateTab: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-activate-tab', handler);
    return () => ipcRenderer.removeListener('shell:extensions-activate-tab', handler);
  },
  onExtensionsCloseTab: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:extensions-close-tab', handler);
    return () => ipcRenderer.removeListener('shell:extensions-close-tab', handler);
  },
  devSyncAvailable: () => ipcRenderer.invoke('shell:dev-sync-available'),
  devSyncCheck: () => ipcRenderer.invoke('shell:dev-sync-check'),
  devSyncApply: () => ipcRenderer.invoke('shell:dev-sync-apply'),
  updateCheck: () => ipcRenderer.invoke('shell:update-check'),
  updateDownload: () => ipcRenderer.invoke('shell:update-download'),
  updateSkip: (version) => ipcRenderer.invoke('shell:update-skip', version),
  updateInstall: () => ipcRenderer.invoke('shell:update-install'),
  updateStatus: () => ipcRenderer.invoke('shell:update-status'),
  onUpdateStatus: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('shell:update-status', handler);
    return () => ipcRenderer.removeListener('shell:update-status', handler);
  },
});

// Enables <browser-action-list> (pinned extension icons with badges) in the chrome UI. This preload is
// sandboxed: require() only knows 'electron', so the library module is fetched from main (one fixed
// file, app windows only) and evaluated with this require.
try {
  const src = ipcRenderer.sendSync('shell:extensions-browser-action-source');
  if (typeof src === 'string' && src) {
    const mod = { exports: {} };
    // process is a preload-local in the sandbox, not a global: pass it in.
    new Function('require', 'module', 'exports', 'process', src)(require, mod, mod.exports, process);
    mod.exports.injectBrowserAction();
  }
} catch (err) {
  console.warn('[preload] browser-action inject', err && err.message);
}
