/// <reference types="vite/client" />

export {};

type PwStatus = {
  setup: boolean;
  unlocked: boolean;
  remember: boolean;
  rememberAvailable: boolean;
  entryCount: number;
  idleMinutes: number;
  /** Vault file and its backup cannot be read. */
  damaged?: boolean;
  /** Master password typed since the last lock: passwords may be shown. */
  masterTyped?: boolean;
  masterMinChars?: number;
  ok?: boolean;
  error?: string;
};

type PwPublicEntry = {
  id: string;
  origin: string;
  username: string;
  note: string;
  hasTotp: boolean;
  createdAt: number;
  lastUsedAt: number;
  updatedAt: number;
  /** Only in results for a page: same address, or another subdomain of the site. */
  match?: 'exact' | 'site';
};

type PwFail = { ok: false; error?: string; code?: string };

/** Tab handed between windows (tear-off). */
type PageMenuItem = {
  index: number;
  type: string;
  label: string;
  enabled: boolean;
  visible: boolean;
  checked: boolean;
  accelerator: string;
  tag: string;
  icon?: string;
  items?: PageMenuItem[];
};

type PageMenu = {
  token: number;
  webContentsId: number;
  x: number;
  y: number;
  items: PageMenuItem[];
};

type DetachedTab = {
  url: string;
  title?: string;
  favicon?: string;
  pinned?: boolean;
  second?: boolean;
  navHistory?: { urlChain: string[]; index: number } | null;
};

declare global {
  type UpdatePayload = {
    status: string;
    info?: { version?: string; percent?: number };
    skipped?: boolean;
    flatpak?: boolean;
    error?: string;
  };

  interface Window {
    shell?: {
      platform: () => Promise<string>;
      debugMouse?: boolean;
      appInfo: () => Promise<{
        appVersion: string;
        electron: string;
        chrome: string;
        node: string;
        v8?: string;
        platform: string;
        package?: string;
        userData?: string;
        packaged?: boolean;
      }>;
      openUserData: () => Promise<{ ok: boolean }>;
      openLogsFolder: () => Promise<{ ok: boolean }>;
      /** Dev-only git sync (undefined / unavailable when packaged) */
      devSyncAvailable?: () => Promise<{ ok: boolean; available: boolean }>;
      devSyncCheck?: () => Promise<{
        ok: boolean;
        error?: string;
        dirty?: boolean;
        dirtyFiles?: string[];
        behind?: number;
        ahead?: number;
        canFastForward?: boolean;
        message?: string;
        commits?: { hash: string; author: string; subject: string }[];
        upstream?: string;
      }>;
      devSyncApply?: () => Promise<{
        ok: boolean;
        error?: string;
        pulled?: boolean;
        npmCi?: boolean;
        message?: string;
      }>;
      updateCheck?: () => Promise<{ ok: boolean; error?: string; status?: string }>;
      updateDownload?: () => Promise<{ ok: boolean; error?: string }>;
      updateSkip?: (version: string) => Promise<{ ok: boolean }>;
      updateInstall?: () => Promise<{ ok: boolean; error?: string }>;
      updateStatus?: () => Promise<UpdatePayload>;
      onUpdateStatus?: (cb: (payload: UpdatePayload) => void) => () => void;
      newWindow: (opts?: {
        boot?: 'private' | 'tor';
        restoreTabs?: {
          url: string;
          title?: string;
          favicon?: string;
          pinned?: boolean;
          second?: boolean;
          navHistory?: unknown;
        }[];
      }) => Promise<{ ok: boolean }>;
      getWindowBoot: () => Promise<{
        mode: string;
        secondary?: boolean;
        /** The tabs of this window from before its process died. */
        recovered?: import('./lib/sessionBoot').SavedSession | null;
        partition?: string | null;
        restoreTabs?:
          | {
              url: string;
              title?: string;
              favicon?: string;
              pinned?: boolean;
              second?: boolean;
              navHistory?: unknown;
            }[]
          | null;
      }>;
      windowClosingAck: () => Promise<{ ok: boolean }>;
      onWindowClosing: (cb: () => void) => () => void;
      onWindowBoot: (
        cb: (payload: { mode?: string; partition?: string | null }) => void,
      ) => () => void;
      quitApp: () => Promise<{ ok: boolean }>;
      windowToggleFullscreen: () => Promise<{ ok: boolean; fullScreen?: boolean }>;
      torStart: (opts?: { proxyUrl?: string }) => Promise<{
        ok: boolean;
        active?: boolean;
        isTor?: boolean;
        partition?: string | null;
        proxyUrl?: string;
        exitIp?: string | null;
        exitCountry?: string | null;
        lastCheck?: number | null;
        error?: string | null;
        code?: string;
        dnsMode?: string;
        dnsNote?: string;
        embeddedTor?: boolean;
        embeddedTorNote?: string;
        ua?: string;
      }>;
      torStop: () => Promise<Record<string, unknown>>;
      torStatus: () => Promise<Record<string, unknown>>;
      torRefresh: () => Promise<Record<string, unknown>>;
      torNewIdentity: () => Promise<
        Record<string, unknown> & {
          ok?: boolean;
          partition?: string | null;
          exitIp?: string | null;
          error?: string | null;
          note?: string;
        }
      >;
      torCircuit: () => Promise<{
        ok: boolean;
        exitIp?: string | null;
        exitCountry?: string | null;
        circuits?: {
          id: string;
          status: string;
          path: { fingerprint: string; nickname: string | null }[];
        }[];
        error?: string;
        limitation?: string;
      }>;
      torBridges: (next?: {
        mode?: 'none' | 'obfs4' | 'snowflake' | 'meek' | 'custom';
        customLines?: string[];
      }) => Promise<Record<string, unknown> & { ok?: boolean; error?: string }>;
      torSelftest: (proxyUrl?: string) => Promise<{
        ok: boolean;
        host?: string;
        port?: number;
        rules?: string;
        dnsMode?: string;
        note?: string;
      }>;
      torDaemonAutostart: (
        enabled: boolean,
      ) => Promise<{ ok: boolean; enabled?: boolean; path?: string; error?: string }>;
      torDaemonStatus: () => Promise<Record<string, unknown>>;
      onTorProgress: (
        cb: (ev: { phase?: string; message?: string; percent?: number }) => void,
      ) => () => void;
      adblockConfig: (next?: {
        enabled?: boolean;
        network?: boolean;
        cosmetic?: boolean;
        trackers?: boolean;
        customRules?: string[];
        level?: 'standard' | 'strict';
        exceptions?: string[];
        builtinDisabled?: string[];
        listsEnabled?: Record<string, boolean>;
        updateLists?: boolean;
        forceLists?: boolean;
      }) => Promise<{
        enabled: boolean;
        network: boolean;
        cosmetic: boolean;
        trackers: boolean;
        customRules: string[];
        level?: 'standard' | 'strict';
        exceptions?: string[];
        builtinDisabled?: string[];
        blockedCount: number;
        blockedToday: number;
        ruleHosts: number;
        lists?: {
          id: string;
          name: string;
          url: string;
          enabled: boolean;
          updatedAt: number | null;
        }[];
        builtinExceptions?: {
          id: string;
          pattern: string;
          pathPrefix: string | null;
          enabled: boolean;
          builtin: boolean;
        }[];
      }>;
      adblockStatus: () => Promise<{
        enabled: boolean;
        blockedCount: number;
        blockedToday: number;
        ruleHosts: number;
        ready?: boolean;
        networkActive?: boolean;
        /** An enabled adblocker extension took over network filtering. */
        lists?: {
          id: string;
          name: string;
          enabled: boolean;
          updatedAt: number | null;
        }[];
      }>;
      adblockCosmetic: () => Promise<string>;
      adblockPageScript: (pageUrl: string) => Promise<string>;
      adblockClearStats: () => Promise<{ blockedCount: number; blockedToday: number }>;
      adblockUpdateLists: () => Promise<Record<string, unknown>>;
      perfBoot: (
        next?: Record<string, unknown>,
      ) => Promise<Record<string, unknown> & { needsRestart?: boolean }>;
      perfApplySession: (opts?: {
        cacheMb?: number;
        backgroundThrottling?: boolean;
        spellcheck?: boolean;
      }) => Promise<{ ok: boolean; spellcheck?: boolean }>;
      perfClearCache: () => Promise<{ ok: boolean }>;
      clearSiteData: () => Promise<{ ok: boolean }>;
      perfGraphics: () => Promise<{ card: string }>;
      perfMemory: () => Promise<{
        processes: number;
        workingSetMb: number;
        privateMb: number;
        metrics: { type: string; cpu: number; memMb: number }[];
      }>;
      windowKind?: 'normal' | 'private' | 'tor';
      setTitleBar: (opts: { color?: string; symbolColor?: string; height?: number }) => Promise<{
        ok: boolean;
        color?: string;
        symbolColor?: string;
        height?: number;
        error?: string;
      }>;
      setLightSites?: (hosts: string[]) => Promise<{ ok: boolean }>;
      setNativeTheme: (source: 'dark' | 'light' | 'system') => Promise<{ ok: boolean }>;
      setUiLocale: (locale: 'auto' | 'pl' | 'en') => Promise<{ ok: boolean; locale?: 'pl' | 'en' }>;
      passwordsStatus: () => Promise<PwStatus>;
      passwordsSetup: (
        master: string,
        remember?: boolean,
      ) => Promise<PwStatus & { rememberError?: string }>;
      passwordsUnlock: (
        master: string,
        remember?: boolean | null,
      ) => Promise<PwStatus & { rememberError?: string }>;
      passwordsLock: () => Promise<{ ok: boolean; reason?: string }>;
      passwordsConfirmMaster: (master: string) => Promise<{ ok: true } | PwFail>;
      passwordsChangeMaster: (oldPw: string, newPw: string) => Promise<{ ok: true } | PwFail>;
      passwordsRemember: (
        on: boolean,
      ) => Promise<{ ok: boolean; remember?: boolean; error?: string; code?: string }>;
      passwordsReset: () => Promise<PwStatus>;
      passwordsIdle: (n: number) => Promise<{ idleMinutes: number }>;
      passwordsList: (q?: string) => Promise<PwPublicEntry[] | PwFail>;
      passwordsGet: (id: string) => Promise<
        | (PwPublicEntry & {
            password: string;
            totpSecret: string;
            history: { password: string; until: number }[];
            code?: undefined;
          })
        | PwFail
      >;
      passwordsFind: (pageUrl: string) => Promise<PwPublicEntry[] | PwFail>;
      passwordsAutofill: (
        id: string,
        pageUrl: string,
        opts?: { field?: 'login' | 'otp'; trace?: boolean },
      ) => Promise<{ username: string; password: string } | { ok?: true; code: string } | PwFail>;
      passwordsAdd: (entry: {
        origin?: string;
        username?: string;
        password?: string;
        note?: string;
        totpSecret?: string;
      }) => Promise<PwPublicEntry | PwFail>;
      passwordsUpdate: (
        id: string,
        patch: Record<string, unknown>,
      ) => Promise<PwPublicEntry | PwFail>;
      passwordsRemove: (id: string) => Promise<{ ok: boolean; error?: string }>;
      passwordsNeverAdd: (origin: string) => Promise<{ ok: boolean; neverSave?: string[] }>;
      passwordsNeverList: () => Promise<string[] | PwFail>;
      passwordsNeverRemove: (origin: string) => Promise<{ ok: boolean; error?: string }>;
      passwordsShouldSave: (
        pageUrl: string,
        username: string,
        password: string,
      ) => Promise<
        | {
            offer: boolean;
            reason?: string;
            mode?: string;
            locked?: boolean;
            token?: string;
            origin?: string;
            username?: string;
          }
        | PwFail
      >;
      passwordsConfirmSave: (
        token: string,
        edits?: { username?: string },
      ) => Promise<{ id?: string; origin?: string; ok?: boolean; error?: string }>;
      passwordsDismissSave: (token: string) => Promise<{ ok: boolean; error?: string }>;
      passwordsGenerate: (opts?: Record<string, unknown>) => Promise<{
        password: string;
        score: number;
        label: string;
        length: number;
        bits: number;
        kind: string;
      }>;
      passwordsStrength: (
        pw: string,
        hints?: string[],
      ) => Promise<{ score: number; label: string; length: number }>;
      passwordsTotp: (
        id: string,
      ) => Promise<{ code: string; remaining: number; period: number } | { ok: false }>;
      passwordsCopy: (
        id: string,
      ) => Promise<{ ok: boolean; clearMs?: number; error?: string; code?: string }>;
      passwordsCopyText: (text: string) => Promise<{ ok: boolean; clearMs?: number }>;
      passwordsAudit: () => Promise<
        | {
            total: number;
            weak: (PwPublicEntry & { strength: string })[];
            reused: PwPublicEntry[];
            old: PwPublicEntry[];
          }
        | PwFail
      >;
      passwordsLeaks: () => Promise<{
        ok: boolean;
        leaked?: (PwPublicEntry & { count: number })[];
        error?: string;
      }>;
      passwordsExport: (master: string) => Promise<{ ok: boolean; csv?: string; error?: string }>;
      passwordsImport: (csv: string) => Promise<{
        ok: boolean;
        added?: number;
        updated?: number;
        unchanged?: number;
        skipped?: number;
        error?: string;
      }>;
      metricsSubscribe: () => Promise<{ ok: boolean; subscribers: number; intervalMs: number }>;
      metricsUnsubscribe: () => Promise<{ ok: boolean; subscribers: number }>;
      metricsSubscribeLive: () => Promise<{
        ok: boolean;
        subscribers: number;
        intervalMs?: number;
        mode?: string;
      }>;
      metricsUnsubscribeLive: () => Promise<{ ok: boolean; subscribers: number }>;
      metricsSubscribeDiscard: () => Promise<{
        ok: boolean;
        subscribers: number;
        intervalMs?: number;
        mode?: string;
      }>;
      metricsUnsubscribeDiscard: () => Promise<{ ok: boolean; subscribers: number }>;
      metricsSetGuests: (
        list: {
          id: string;
          kind: 'tab' | 'side';
          title?: string;
          url?: string;
          favicon?: string;
          webContentsId?: number | null;
        }[],
      ) => Promise<{ ok: boolean }>;
      metricsLowPower: (on: boolean) => Promise<{ ok: boolean; intervalMs: number }>;
      metricsSnapshot: () => Promise<Record<string, unknown>>;
      permissionsList: () => Promise<Record<string, Record<string, string>>>;
      permissionsRevoke: (origin: string, permission?: string) => Promise<{ ok: boolean }>;
      permissionsRespond: (
        askId: string,
        allow: boolean,
        remember: boolean,
        origin: string,
        permission: string,
      ) => Promise<{ ok: boolean }>;
      onAdblockBlocked: (cb: (n: number) => void) => () => void;
      onServicesReady: (cb: (payload?: { adblock?: unknown; at?: number }) => void) => () => void;
      onOpenUrl: (
        cb: (
          payload:
            | {
                url: string;
                tor?: boolean;
                private?: boolean;
                background?: boolean;
                beside?: boolean;
                window?: boolean;
                second?: boolean;
              }
            | string,
        ) => void,
      ) => () => void;
      onPopupBlocked: (
        cb: (payload: { url?: string; origin?: string; webContentsId?: number }) => void,
      ) => () => void;
      popupAllow: (origin: string) => Promise<{ ok: boolean; origin?: string }>;
      popupOpenAllowed: (
        url: string,
        webContentsId?: number,
      ) => Promise<{ ok: boolean; via?: string; reason?: string }>;
      onContextAction: (
        cb: (payload: {
          action?: string;
          url?: string;
          text?: string;
          tor?: boolean;
          private?: boolean;
        }) => void,
      ) => () => void;
      setDevtoolsEnabled: (enabled: boolean) => Promise<{ ok: boolean; enabled: boolean }>;
      setShortcutTrap: (enabled: boolean) => Promise<{ ok: boolean; enabled?: boolean }>;
      onShortcut: (
        cb: (payload: {
          key: string;
          code?: string;
          ctrl?: boolean;
          shift?: boolean;
          alt?: boolean;
          meta?: boolean;
          /** The page got it first and did not want it. */
          left?: boolean;
          /** 'keyUp' = Ctrl/Meta released inside a page */
          type?: 'keyUp';
        }) => void,
      ) => () => void;
      onGuestKey: (cb: (payload: { key?: string; code?: string }) => void) => () => void;
      onBrowserNav: (
        cb: (payload: { dir?: string; source?: string; handled?: boolean }) => void,
      ) => () => void;
      onPasswordsLocked: (cb: () => void) => () => void;
      onMetrics: (cb: (payload: Record<string, unknown>) => void) => () => void;
      onPageMenu: (cb: (menu: PageMenu) => void) => () => void;
      pageMenuRun: (
        token: number,
        path: number[],
        offset?: { x: number; y: number },
      ) => Promise<{ ok: boolean }>;
      siteInfo: (webContentsId: number) => Promise<{
        origin: string;
        blocked: number;
        permissions: Record<string, 'allow' | 'deny' | undefined>;
        popups: boolean;
      } | null>;
      siteSetPermission: (
        webContentsId: number,
        name: string,
        allow: boolean,
      ) => Promise<{ ok: boolean }>;
      siteClearData: (webContentsId: number) => Promise<{ ok: boolean }>;
      onPermissionAsk: (cb: (req: Record<string, unknown>) => void) => () => void;
      privacyConfig: (next?: Record<string, unknown>) => Promise<Record<string, unknown>>;
      privacyExceptionAdd: (host: string) => Promise<Record<string, unknown>>;
      privacyExceptionRemove: (host: string) => Promise<Record<string, unknown>>;
      privacyBlocked: (
        webContentsId: number,
      ) => Promise<{ count: number; list: { host: string; url: string; at?: number }[] }>;
      faviconCacheGet: (pageUrl: string) => Promise<string | null>;
      faviconCachePut: (pageUrl: string, faviconUrl: string) => Promise<string | null>;
      historyConfig: (next?: { retention?: '7' | '30' | '90' | 'always' | 'off' }) => Promise<{
        retention: string;
        count: number;
        queries: number;
      }>;
      historyStatus: () => Promise<{ retention: string; count: number; queries: number }>;
      historyRecordVisit: (opts: {
        url: string;
        title?: string;
        typed?: boolean;
        soft?: boolean;
        tor?: boolean;
      }) => Promise<{ ok: boolean; reason?: string; soft?: boolean }>;
      historyRecordQuery: (
        q: string,
        opts?: { tor?: boolean },
      ) => Promise<{ ok: boolean; reason?: string }>;
      historyImportQueries: (
        items: { q: string; at?: number }[],
      ) => Promise<{ ok: boolean; imported?: number }>;
      linkPreviewRegister: (webContentsId: number) => Promise<{ ok: boolean; id?: number }>;
      linkPreviewUnregister: (webContentsId: number) => Promise<{ ok: boolean; id?: number }>;
      historySuggest: (
        q: string,
        opts?: {
          openTabs?: { id: string; title: string; url: string }[];
          shortcuts?: { id: string; label: string; url: string }[];
          bangs?: { key: string; label: string }[];
          bookmarks?: { title?: string; url: string }[];
          suggestHistory?: boolean;
          suggestBangs?: boolean;
          limit?: number;
          tor?: boolean;
        },
      ) => Promise<{
        completion: { host: string; fill: string } | null;
        groups: {
          label: string;
          items: {
            kind: string;
            title: string;
            subtitle?: string;
            url?: string;
            fill?: string;
            id?: string;
            tabId?: string;
            faviconKey?: string;
            score?: number;
          }[];
        }[];
        tookMs?: number;
      }>;
      historyList: (opts?: { q?: string; limit?: number; offset?: number }) => Promise<{
        total: number;
        items: {
          id: string;
          url: string;
          title: string;
          faviconKey: string;
          lastVisit: number;
          visitCount: number;
          typedCount: number;
        }[];
        queries: { q: string; at: number }[];
        retention: string;
      }>;
      historyDelete: (id: string) => Promise<{ ok: boolean }>;
      historyDeleteDomain: (host: string) => Promise<{ ok: boolean; removed?: number }>;
      historyClear: (opts?: {
        range?: 'hour' | 'day' | 'week' | 'all' | number;
      }) => Promise<{ ok: boolean }>;
      historyRemoveQuery: (q: string) => Promise<{ ok: boolean }>;
      spellcheckConfig: (next?: { enabled?: boolean }) => Promise<{
        ok: boolean;
        enabled?: boolean;
        langs?: string[];
      }>;
      sessionLoad: () => Promise<{
        version: number;
        dirtyExit: boolean;
        savedAt: number;
        activeId: string | null;
        tabs: {
          id: string;
          url: string;
          title: string;
          favicon?: string;
          pinned?: boolean;
          second?: boolean;
          groupId?: string;
          index?: number;
          navHistory?: {
            url?: string;
            title?: string;
            urlChain?: string[];
            index?: number;
          } | null;
        }[];
        groups?: { id: string; name: string; color: string; collapsed?: boolean }[];
        splits?: { left: string; right: string; ratio: number }[];
        closedTabs: {
          id: string;
          url: string;
          title: string;
          favicon?: string;
          pinned?: boolean;
          second?: boolean;
          index: number;
          navHistory?: {
            url?: string;
            title?: string;
            urlChain?: string[];
            index?: number;
          } | null;
          closedAt: number;
        }[];
        window: { x?: number; y?: number; width: number; height: number; isMaximized?: boolean };
      }>;
      sessionStatus: () => Promise<{
        dirtyExit: boolean;
        tabCount: number;
        closedCount: number;
        savedAt: number;
        hasSession: boolean;
      }>;
      secondAccountClear: () => Promise<{ ok: boolean }>;
      translateDetect?: (
        webContentsId: number,
        to: string,
      ) => Promise<{ from: string; to: string; bytes: number } | null>;
      translateStart?: (
        webContentsId: number,
        pair: { from: string; to: string },
      ) => Promise<{ ok: boolean; error?: string }>;
      translateStop?: (webContentsId: number) => Promise<{ ok: boolean }>;
      translateCancel?: (pair: { from: string; to: string }) => Promise<{ ok: boolean }>;
      translateList?: () => Promise<{ key: string; bytes: number }[]>;
      translateRemove?: (key: string) => Promise<{ ok: boolean }>;
      /** Which of the sites "forgotten after closing" this window has open, with their addresses. */
      forgetReport?: (sites: [string, string[]][]) => Promise<void>;
      forgetKeep?: (site: string) => Promise<void>;
      /** `poczta.onet.pl` -> `onet.pl`. */
      siteName?: (url: string) => Promise<string>;
      onForgetSoon?: (cb: (site: string) => void) => () => void;
      hideSteer?: (
        webContentsId: number,
        action: 'start' | 'bigger' | 'smaller' | 'stop',
        point?: { x: number; y: number },
      ) => Promise<boolean | null>;
      /** Hides the chosen element and gives its name, or null when it could not be named. */
      hideTake?: (webContentsId: number) => Promise<string | null>;
      hideList?: (webContentsId: number) => Promise<{ selector: string; label: string }[]>;
      /** Without a selector: everything that is hidden on the site. */
      hideRemove?: (
        webContentsId: number,
        selector?: string,
      ) => Promise<{ selector: string; label: string }[]>;
      onHideElement?: (
        cb: (at: { webContentsId: number; x: number; y: number }) => void,
      ) => () => void;
      readerCheck?: (webContentsId: number) => Promise<boolean>;
      readerArticle?: (
        webContentsId: number,
      ) => Promise<import('./features/reader/state').Article | null>;
      readerImage?: (
        webContentsId: number,
        url: string,
      ) => Promise<{ type: string; bytes: ArrayBuffer } | null>;
      onTranslateState?: (
        cb: (ev: {
          id: number;
          state: 'downloading' | 'on' | 'error';
          done?: number;
          total?: number;
        }) => void,
      ) => () => void;
      pageShotTake?: (
        webContentsId: number,
        whole: boolean,
      ) => Promise<{
        parts: { y: number; png: Uint8Array<ArrayBuffer> }[];
        width: number;
        height: number;
        /** The page is longer than the picture may be. */
        cut: boolean;
      } | null>;
      pageShotCopy?: (png: Uint8Array) => Promise<{ ok: boolean }>;
      pageShotSave?: (
        png: Uint8Array,
        name: string,
      ) => Promise<{ ok: boolean; canceled?: boolean }>;
      onPageShotProgress?: (cb: (part: number) => void) => () => void;
      /** Names of the microphone and the camera for pages; empty leaves it to the system. */
      mediaDevicesGet?: () => Promise<{ audio: string; video: string }>;
      mediaDevicesSet?: (chosen: { audio: string; video: string }) => Promise<unknown>;
      copyCreate?: (what: {
        password: string;
        withHistory: boolean;
        settings: unknown;
      }) => Promise<{ ok: boolean; name?: string; canceled?: boolean; error?: string }>;
      copyPick?: () => Promise<{ ok: boolean; name?: string; canceled?: boolean; code?: string }>;
      copyUnlock?: (password: string) => Promise<{
        ok: boolean;
        code?: string;
        createdAt?: number;
        version?: string;
        bookmarks?: number;
        notes?: number;
        history?: number;
        passwords?: number | null;
        extensions?: { id: string; name: string }[];
        settings?: Record<string, unknown> | null;
      }>;
      copyRestore?: (
        want: Record<string, boolean>,
        settings: unknown,
      ) => Promise<{ ok: boolean; error?: string }>;
      copyCanUndo?: () => Promise<{ ok: boolean }>;
      copyUndo?: () => Promise<{ ok: boolean; settings?: Record<string, unknown> | null }>;
      sessionSave: (
        snapshot: Record<string, unknown>,
      ) => Promise<{ ok: boolean; count?: number; closed?: number }>;
      sessionClear: () => Promise<{ ok: boolean }>;
      sessionDismissCrash: () => Promise<{ ok: boolean }>;
      sessionMarkClean: () => Promise<{ ok: boolean }>;
      sessionPushClosedWindow: (
        tabs: {
          id?: string;
          url: string;
          title?: string;
          favicon?: string;
          pinned?: boolean;
          second?: boolean;
          index?: number;
          navHistory?: unknown;
          closedAt?: number;
        }[],
      ) => Promise<{ ok: boolean; count?: number; error?: string }>;
      sessionPopClosedWindow: () => Promise<{
        tabs: {
          id: string;
          url: string;
          title: string;
          favicon?: string;
          pinned?: boolean;
          second?: boolean;
          index: number;
          navHistory?: unknown;
          closedAt: number;
        }[];
        closedAt: number;
      } | null>;
      sessionNavHistory: (webContentsId: number) => Promise<{
        url: string;
        title: string;
        urlChain?: string[];
        index?: number;
      } | null>;
      downloadsPickFolder?: () => Promise<string>;
      downloadsList: () => Promise<
        {
          id: string;
          url: string;
          filename: string;
          savePath: string;
          receivedBytes: number;
          totalBytes: number;
          state: string;
          startedAt: number;
          endedAt?: number;
          speedBps: number;
          canResume: boolean;
          tor: boolean;
          risky?: boolean;
          fileMissing?: boolean;
        }[]
      >;
      downloadsConfig: (next?: {
        folder?: string;
        askWhere?: boolean;
      }) => Promise<{ folder: string; askWhere: boolean }>;
      downloadsPause: (id: string) => Promise<{ ok: boolean; error?: string }>;
      downloadsResume: (id: string) => Promise<{ ok: boolean; error?: string }>;
      downloadsCancel: (id: string) => Promise<{ ok: boolean }>;
      downloadsRemove: (id: string) => Promise<{ ok: boolean }>;
      downloadsClear: () => Promise<{ ok: boolean }>;
      downloadsOpen: (id: string) => Promise<{ ok: boolean; error?: string }>;
      downloadsShow: (id: string) => Promise<{ ok: boolean; error?: string }>;
      downloadsTrash: (id: string) => Promise<{ ok: boolean; error?: string }>;
      downloadsIcon: (id: string) => Promise<string | null>;
      downloadsDrag: (id: string) => Promise<{ ok: boolean; error?: string }>;
      /** A tab was opened only to fetch a file and has no page of its own. */
      onDownloadsOnly?: (cb: (webContentsId: number) => void) => () => void;
      onDownloadsChanged: (cb: (list: unknown[]) => void) => () => void;
      defaultBrowserStatus?: () => Promise<{ supported: boolean; isDefault: boolean }>;
      defaultBrowserSet?: () => Promise<{ ok: boolean; opened?: boolean }>;
      onScreenAsk?: (
        cb: (msg: { askId: string; cancel?: boolean } & Record<string, unknown>) => void,
      ) => () => void;
      screenRespond?: (
        askId: string,
        choice: { id: string; audio: boolean } | null,
      ) => Promise<{ ok: boolean }>;
      /** Links that started Vio. `listens`: from now on they come as events. */
      launchUrls?: (listens?: boolean) => Promise<string[]>;
      browserImportList?: () => Promise<import('./lib/browserImport').BrowserProfile[]>;
      browserImportRun?: (
        id: string,
        what: import('./lib/browserImport').ImportChoice,
      ) => Promise<import('./lib/browserImport').ImportAnswer>;
      bookmarksSaveExport: (
        html: string,
      ) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }>;
      bookmarksGet: () => Promise<{
        ok: boolean;
        bookmarks?: {
          id: string;
          title: string;
          url: string;
          folderId?: string;
          createdAt: number;
          iconOnly?: boolean;
        }[];
        folders?: { id: string; title: string; parentId?: string }[];
      }>;
      bookmarksReplace: (payload: { bookmarks?: unknown[]; folders?: unknown[] }) => Promise<{
        ok: boolean;
        bookmarks?: unknown[];
        folders?: unknown[];
      }>;
      onBookmarksChanged: (
        cb: (payload: { bookmarks?: unknown[]; folders?: unknown[] }) => void,
      ) => () => void;
      bookmarksMigrate: (payload: { bookmarks?: unknown[]; folders?: unknown[] }) => Promise<{
        ok: boolean;
        migrated?: boolean;
        bookmarks?: unknown[];
        folders?: unknown[];
      }>;
      searchSuggest: (q: string) => Promise<string[]>;
      weatherFetch: (opts: { location?: string; lat?: number; lon?: number }) => Promise<{
        ok: boolean;
        error?: string;
        place?: { name: string; country: string; admin1: string; lat: number; lon: number };
        current?: {
          temperature_2m?: number;
          weather_code?: number;
          wind_speed_10m?: number;
          relative_humidity_2m?: number;
          time?: string;
        } | null;
        hourly?: {
          time?: string[];
          temperature_2m?: number[];
          weather_code?: number[];
        } | null;
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
        } | null;
      }>;
      weatherSuggest: (opts: { q: string }) => Promise<{
        ok: boolean;
        error?: string;
        places: {
          name: string;
          country: string;
          admin1: string;
          lat: number;
          lon: number;
          label: string;
        }[];
      }>;
      homeBgPick: () => Promise<{
        ok: boolean;
        canceled?: boolean;
        path?: string;
        url?: string;
      }>;
      homeBgClear: () => Promise<{ ok: boolean }>;
      notesList: (opts?: { q?: string }) => Promise<{
        ok: boolean;
        notes?: {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          updatedAt: number;
        }[];
        error?: string;
      }>;
      notesCreate: (opts?: { body?: string; title?: string }) => Promise<{
        ok: boolean;
        note?: {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          updatedAt: number;
        };
        error?: string;
      }>;
      notesUpdate: (
        id: string,
        patch?: { body?: string; title?: string },
      ) => Promise<{
        ok: boolean;
        note?: {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          updatedAt: number;
        };
        error?: string;
      }>;
      notesDelete: (id: string) => Promise<{ ok: boolean; error?: string }>;
      notesMigrateLegacy: (text: string) => Promise<{
        ok: boolean;
        migrated?: boolean;
        note?: {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          updatedAt: number;
        };
        notes?: {
          id: string;
          title: string;
          body: string;
          createdAt: number;
          updatedAt: number;
        }[];
        error?: string;
      }>;
      tabArchiveList: () => Promise<{
        ok: boolean;
        entries?: {
          id: string;
          url: string;
          title: string;
          favicon?: string;
          archivedAt: number;
          scrollY?: number;
          session?: { stack: string[]; index: number };
          navHistory?: {
            url?: string;
            title?: string;
            urlChain?: string[];
            index?: number;
          } | null;
        }[];
        error?: string;
      }>;
      tabArchiveAdd: (entry: {
        id?: string;
        url: string;
        title?: string;
        favicon?: string;
        archivedAt?: number;
        scrollY?: number;
        session?: { stack: string[]; index: number };
        navHistory?: {
          url?: string;
          title?: string;
          urlChain?: string[];
          index?: number;
        } | null;
      }) => Promise<{
        ok: boolean;
        entry?: {
          id: string;
          url: string;
          title: string;
          favicon?: string;
          archivedAt: number;
        };
        entries?: unknown[];
        error?: string;
      }>;
      tabArchiveRemove: (id: string) => Promise<{
        ok: boolean;
        entries?: unknown[];
        error?: string;
      }>;
      tabArchiveClear: () => Promise<{ ok: boolean; entries?: unknown[] }>;
      extensionsLoaded?: () => Promise<boolean>;
      extensionsList: () => Promise<{
        ok: boolean;
        extensions?: {
          id: string;
          name: string;
          version: string;
          enabled: boolean;
          pinned?: boolean;
          second?: boolean;
          permissions?: string[];
          loaded?: boolean;
          manifestVersion?: number;
          path?: string;
          source?: string;
          electronId?: string | null;
          chromeId?: string;
          icon?: string | null;
          limitedSupport?: boolean;
          warnings?: string[];
          canUpdate?: boolean;
          hasPopup?: boolean;
          hasOptions?: boolean;
          allSites?: boolean;
          sites?: string[] | null;
          reach?: string[];
          waiting?: { version: string; permissions: string[] };
          commands?: { name: string; description: string; shortcut: string }[];
          errors?: { text: string; count: number }[];
        }[];
      }>;
      extensionsInstallFolder: () => Promise<{
        ok: boolean;
        canceled?: boolean;
        error?: string;
        extension?: unknown;
      }>;
      extensionsInstallStore: (input: string) => Promise<{
        ok: boolean;
        canceled?: boolean;
        error?: string;
        extension?: unknown;
      }>;
      extensionsInstallRespond: (askId: string, allow: boolean) => Promise<{ ok: boolean }>;
      extensionsSetEnabled: (
        id: string,
        enabled: boolean,
      ) => Promise<{ ok: boolean; error?: string }>;
      extensionsSetPinned: (
        id: string,
        pinned: boolean,
      ) => Promise<{ ok: boolean; error?: string }>;
      extensionsRemove: (id: string) => Promise<{ ok: boolean; error?: string }>;
      extensionsUpdate: (
        id: string,
        accept?: boolean,
      ) => Promise<{
        ok: boolean;
        waiting?: boolean;
        error?: string;
        extension?: unknown;
      }>;
      extensionsOpenAction: (
        id: string,
        opts?: {
          anchorRect?: { x: number; y: number; width?: number; height?: number };
          webContentsId?: number;
        },
      ) => Promise<{ ok: boolean; error?: string; url?: string }>;
      /** Opens the extension's options page (options_ui / options_page) in its own window. */
      extensionsOpenOptions: (id: string) => Promise<{ ok: boolean; error?: string }>;
      /** `null`: the extension works on every site it asked for. */
      extensionsSetSites: (id: string, sites: string[] | null) => Promise<{ ok: boolean }>;
      extensionsSetShortcut: (
        id: string,
        name: string,
        shortcut: string,
      ) => Promise<{ ok: boolean; error?: string }>;
      /** The pages of this window (webContents ids) in the order of its tabs. */
      extensionsTabOrder: (
        ids: number[],
        groups: { id: string; name: string; color: string; collapsed: boolean; tabs: number[] }[],
        pinned: number[],
      ) => Promise<void>;
      extensionsPanelShown: (panel: { id: string; tabId?: number } | null) => Promise<void>;
      extensionsPanelClosed: (id: string, tabId?: number) => Promise<void>;
      /** Takes a page back from the extensions that drive it. */
      extensionsStopDebug: (webContentsId: number) => Promise<void>;
      /** Holds the extensions that drive this page, or lets them go on. */
      extensionsGuardPause: (webContentsId: number, on: boolean) => Promise<void>;
      extensionsGuardAnswer: (askId: string, said: 'once' | 'site' | 'no') => Promise<void>;
      extensionsGuardInfo: (id: string) => Promise<{
        sites: string[];
        actions: { site: string; action: string; time: number; count: number }[];
      }>;
      /** Without a site: clears the list of actions. */
      extensionsGuardForget: (id: string, site?: string) => Promise<void>;
      /** Only `askId`: the question is over. */
      onExtensionsGuardAsk: (
        cb: (ask: { askId: string; name?: string; site?: string; kind?: string }) => void,
      ) => () => void;
      onExtensionsTabAction: (
        cb: (payload: { webContentsId: number; action: string; value?: unknown }) => void,
      ) => () => void;
      onExtensionsPanel: (
        cb: (panel: {
          id: string;
          name: string;
          url: string;
          icon?: string | null;
          tabId?: number;
        }) => void,
      ) => () => void;
      /** The page in front. `null`: a page of Vio itself. */
      extensionsSelectTab: (webContentsId: number | null) => Promise<{ ok: boolean }>;
      onExtensionsInstallAsk: (
        cb: (payload: {
          askId: string;
          extensionId: string;
          sourceUrl?: string;
          name?: string;
        }) => void,
      ) => () => void;
      onExtensionsActivateTab: (cb: (payload: { webContentsId: number }) => void) => () => void;
      /** Main → renderer: extension list changed (install, update, remove, enable, pin). */
      onExtensionsChanged: (cb: (added: string) => void) => () => void;
      onExtensionsCloseTab: (cb: (payload: { webContentsId: number }) => void) => () => void;
      onHttpsWarn: (
        cb: (payload: { httpUrl: string; httpsUrl?: string; errorCode?: number }) => void,
      ) => () => void;
      pictureInPicture: (
        webContentsId: number,
        opts?: { enterOnly?: boolean },
      ) => Promise<{ ok: boolean; result?: string; error?: string }>;
      savePage: (
        webContentsId: number,
      ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      printToPdf: (webContentsId: number) => Promise<{
        ok: boolean;
        canceled?: boolean;
        filePath?: string;
        error?: string;
        bytes?: number;
      }>;
      /** Small JPEG data URL of a guest tab of this window, or null. */
      tabCapture?: (webContentsId: number) => Promise<string | null>;
      /** Wayland: the system drags the tab, and the window under it takes the drop. */
      systemTabDrag?: boolean;
      tabDrag?: (on: boolean) => Promise<void>;
      /** Asks when one of these pages has changes that were not saved. */
      tabsMayClose?: (webContentsIds: number[]) => Promise<boolean>;
      /** Sound, the microphone, the camera, and a page that stopped answering. */
      onPageState?: (
        cb: (state: {
          webContentsId: number;
          audible?: boolean;
          mic?: boolean;
          camera?: boolean;
          hung?: boolean;
        }) => void,
      ) => () => void;
      /** Ctrl and the wheel over a page. */
      onPageZoom?: (cb: (zoom: { webContentsId: number; out: boolean }) => void) => () => void;
      /** A site or a proxy asks for a name and a password by itself. */
      onLoginAsk?: (
        cb: (ask: {
          askId: string;
          cancel?: boolean;
          host?: string;
          proxy?: boolean;
          again?: boolean;
          insecure?: boolean;
          webContentsId?: number;
        }) => void,
      ) => () => void;
      /** Starting Vio together with the system. */
      loginStartGet?: () => Promise<{ supported: boolean; on: boolean }>;
      loginStartSet?: (on: boolean) => Promise<{ supported: boolean; on: boolean }>;
      loginRespond?: (
        askId: string,
        answer: { name: string; password: string } | null,
      ) => Promise<boolean>;
      tabUnsaved?: (webContentsId: number) => Promise<boolean>;
      tabDrop?: (x: number) => Promise<void>;
      onTabDrag?: (cb: (on: boolean) => void) => () => void;
      /** The picture of the tab outside the window; null takes it away. */
      tabGhost?: (
        look: {
          title: string;
          icon?: string;
          thumb?: string;
          back: string;
          fore: string;
          border: string;
        } | null,
      ) => Promise<void>;
      /** Tear a tab off: main moves it to a same-type window under the cursor or opens a new one. */
      tabDetach?: (payload: {
        tab: DetachedTab & { mode?: 'normal' | 'tor' | 'private' };
        /** The page, to continue where the person was in it. */
        webContentsId?: number;
        /** The only tab of its window: it may go to another window, not to a new one. */
        last?: boolean;
        screenX: number;
        screenY: number;
      }) => Promise<{ ok: boolean; moved?: boolean }>;
      /** A tab dropped onto this window from another one (x/y relative to the content). */
      onTabReceive?: (
        cb: (payload: { tab?: DetachedTab; x?: number; y?: number }) => void,
      ) => () => void;
      printPage: (
        webContentsId: number,
        opts?: { silent?: boolean },
      ) => Promise<{ ok: boolean; error?: string; mode?: string; silent?: boolean }>;
      certificateRespond: (
        webContentsId: number,
        proceed: boolean,
        rememberHost?: boolean,
      ) => Promise<{ ok: boolean; error?: string }>;
      onCertificateError: (
        cb: (payload: {
          webContentsId: number;
          url: string;
          host: string;
          error: string;
          issuer?: string;
          tor?: boolean;
        }) => void,
      ) => () => void;
    };
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string;
          partition?: string;
          allowpopups?: boolean | string;
          useragent?: string;
          preload?: string;
          webpreferences?: string;
        },
        HTMLElement
      >;
    }
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'browser-action-list': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          partition?: string;
          tab?: number;
          alignment?: string;
        },
        HTMLElement
      >;
    }
  }
}
