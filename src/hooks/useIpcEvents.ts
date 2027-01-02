import { t } from '../i18n/core';
import { dismissToast, toast } from '../lib/toast';
import { t as tr } from '../i18n/core';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useShallow } from 'zustand/react/shallow';
import { adblockPageExceptions } from '../lib/adblockExceptions';
import { getWindowMode, setWindowBoot } from '../lib/windowBoot';
import { tabFromDetached } from '../lib/tabTearOff';
import { EXT_PANEL, extPanelKey, panelForPage } from '../store/uiSlice';
import { HOME_URL, isTabGroupColor, searchUrl, useStore } from '../store';
import { openBeside } from '../lib/openBeside';
import { isInternalPageUrl } from '../lib/tabNavigate';

export type PermAsk = {
  askId: string;
  origin: string;
  permission: string;
  files?: string;
};

export type ExtInstallAsk = {
  askId: string;
  extensionId: string;
  sourceUrl?: string;
  name?: string;
};

export type HttpsWarn = { httpUrl: string; httpsUrl: string };

export type PopupBlocked = {
  url: string;
  origin: string;
  webContentsId: number;
};

export type CertWarn = {
  webContentsId: number;
  url: string;
  host: string;
  error: string;
  issuer?: string;
  tor?: boolean;
};

export type UseIpcEventsArgs = {
  guestWc: Record<string, number>;
  openTorTab: (url?: string) => void | Promise<void>;
  doBrowserNav: (dir: 'back' | 'forward', source?: string) => void;
  setTorProgress: Dispatch<SetStateAction<string | null>>;
  setWindowMode: Dispatch<SetStateAction<'normal' | 'private' | 'tor'>>;
  setWindowPartition: Dispatch<SetStateAction<string | null>>;
  setCertRemember: Dispatch<SetStateAction<boolean>>;
};

export function useIpcEvents({
  guestWc,
  openTorTab,
  doBrowserNav,
  setTorProgress,
  setWindowMode,
  setWindowPartition,
  setCertRemember,
}: UseIpcEventsArgs) {
  const [blockedToday, setBlockedToday] = useState(0);
  const [permQueue, setPermQueue] = useState<PermAsk[]>([]);
  const permAsk = permQueue[0] ?? null;
  const dismissPermAsk = useCallback(
    (askId: string) => setPermQueue((q) => q.filter((a) => a.askId !== askId)),
    [],
  );
  const [extInstallAsk, setExtInstallAsk] = useState<ExtInstallAsk | null>(null);
  const [httpsWarn, setHttpsWarn] = useState<HttpsWarn | null>(null);
  const [popupBlocked, setPopupBlocked] = useState<PopupBlocked | null>(null);
  const [certWarn, setCertWarn] = useState<CertWarn | null>(null);

  const activeId = useStore((s) => s.activeId);
  const tabs = useStore((s) => s.tabs);

  const { setActive, closeTab, newTab, newTorTab, setSessionReady } = useStore(
    useShallow((s) => ({
      setActive: s.setActive,
      closeTab: s.closeTab,
      newTab: s.newTab,
      newTorTab: s.newTorTab,
      setSessionReady: s.setSessionReady,
    })),
  );

  const shellSettings = useStore(
    useShallow((s) => ({
      passwordsIdleMinutes: s.settings.passwordsIdleMinutes,
      torDaemonAutostart: s.settings.torDaemonAutostart,
      adblockEnabled: s.settings.adblockEnabled,
      adblockNetwork: s.settings.adblockNetwork,
      adblockCosmetic: s.settings.adblockCosmetic,
      adblockTrackers: s.settings.adblockTrackers,
      adblockCustomRules: s.settings.adblockCustomRules,
      adblockUpdateLists: s.settings.adblockUpdateLists,
      adblockLevel: s.settings.adblockLevel,
      adblockExceptions: s.settings.adblockExceptions,
      adblockBuiltinDisabled: s.settings.adblockBuiltinDisabled,
      adblockListsEnabled: s.settings.adblockListsEnabled,
      privacyStripTracking: s.settings.privacyStripTracking,
      privacySecGpc: s.settings.privacySecGpc,
      privacyDnt: s.settings.privacyDnt,
      privacyReferrerPolicy: s.settings.privacyReferrerPolicy,
      privacyThirdPartyCookies: s.settings.privacyThirdPartyCookies,
      privacyHttpsOnly: s.settings.privacyHttpsOnly,
      privacyChromeUa: s.settings.privacyChromeUa,
      privacyWebRtc: s.settings.privacyWebRtc,
      privacyFingerprint: s.settings.privacyFingerprint,
      privacyLocalNetwork: s.settings.privacyLocalNetwork,
      privacySiteExceptions: s.settings.privacySiteExceptions,
      privacyDoh: s.settings.privacyDoh,
      privacyDohCustom: s.settings.privacyDohCustom,
      privacyAllowAppNetwork: s.settings.privacyAllowAppNetwork,
      privacyClearOnQuit: s.settings.privacyClearOnQuit,
      startupMode: s.settings.startupMode,
      lightSites: s.settings.lightSites,
      privacyClearOnQuitKeep: s.settings.privacyClearOnQuitKeep,
      historyRetention: s.settings.historyRetention,
      downloadsFolder: s.settings.downloadsFolder,
      downloadsAskWhere: s.settings.downloadsAskWhere,
    })),
  );

  // Before the first page asks for anything, also when a tab is there from the first moment.
  useLayoutEffect(() => {
    void window.shell?.setLightSites?.(shellSettings.lightSites);
  }, [shellSettings.lightSites]);

  const ownPage = useStore((s) =>
    isInternalPageUrl(s.tabs.find((x) => x.id === s.activeId)?.url || ''),
  );
  useEffect(() => {
    const wcId = guestWc[activeId];
    if (ownPage) void window.shell?.extensionsSelectTab?.(null);
    else if (typeof wcId === 'number') void window.shell?.extensionsSelectTab?.(wcId);
  }, [activeId, guestWc, ownPage]);

  const frontPageId = guestWc[activeId] ?? null;
  const setFrontPage = useStore((s) => s.setFrontPage);
  useEffect(() => setFrontPage(frontPageId), [frontPageId, setFrontPage]);

  // Panels: tell the rest of Vio which one is seen, and drop those whose page is gone.
  const extPanels = useStore((s) => s.extPanels);
  const extPanelOpen = useStore(
    (s) => s.settings.sidePanelOpen && s.settings.activeSideAppId === EXT_PANEL,
  );
  const seen = extPanelOpen ? panelForPage(extPanels, frontPageId) : null;
  const seenKey = seen ? JSON.stringify({ id: seen.id, tabId: seen.tabId }) : 'null';
  useEffect(() => {
    void window.shell?.extensionsPanelShown?.(JSON.parse(seenKey));
  }, [seenKey]);
  const panelsBefore = useRef(extPanels);
  useEffect(() => {
    const open = new Set(extPanels.map(extPanelKey));
    for (const p of panelsBefore.current)
      if (!open.has(extPanelKey(p))) void window.shell?.extensionsPanelClosed?.(p.id, p.tabId);
    panelsBefore.current = extPanels;
  }, [extPanels]);
  const pageIds = tabs
    .map((x) => guestWc[x.id])
    .filter((id) => typeof id === 'number')
    .join();
  const pagesBefore = useRef<number[]>([]);
  useEffect(() => {
    const now = pageIds ? pageIds.split(',').map(Number) : [];
    const gone = pagesBefore.current.filter((id) => !now.includes(id));
    pagesBefore.current = now;
    if (gone.length)
      useStore.getState().closeExtPanels((p) => p.tabId !== undefined && gone.includes(p.tabId));
  }, [pageIds]);

  const tabGroups = useStore((s) => s.tabGroups);
  const groupList = JSON.stringify(
    tabGroups.map((g) => ({
      id: g.id,
      name: g.name,
      color: g.color,
      collapsed: Boolean(g.collapsed),
      tabs: tabs
        .filter((x) => x.groupId === g.id)
        .map((x) => guestWc[x.id])
        .filter((id) => typeof id === 'number'),
    })),
  );
  const pinnedIds = tabs
    .filter((x) => x.pinned)
    .map((x) => guestWc[x.id])
    .filter((id) => typeof id === 'number')
    .join();
  useEffect(() => {
    const list = (ids: string) => (ids ? ids.split(',').map(Number) : []);
    void window.shell?.extensionsTabOrder?.(list(pageIds), JSON.parse(groupList), list(pinnedIds));
  }, [pageIds, groupList, pinnedIds]);

  useEffect(
    () =>
      window.shell?.onExtensionsPanel?.((p) => {
        const s = useStore.getState();
        if (p.url) s.openExtPanel(p);
        else
          s.closeExtPanels((x) => x.id === p.id && (!x.tabId || !p.tabId || x.tabId === p.tabId));
      }),
    [],
  );

  useEffect(
    () =>
      window.shell?.onExtensionsTabAction?.(({ webContentsId, action, value }) => {
        const s = useStore.getState();
        if (action === 'debug')
          s.setDrivenPage(webContentsId, value as { names: string[]; paused: boolean });
        const id = Object.entries(guestWc).find(([, wc]) => wc === webContentsId)?.[0];
        if (action === 'reopen') s.reopenClosedTab();
        if (!id) return;
        if (action === 'move') {
          // Counted like chrome.tabs does it: only tabs that have a page.
          const loaded = s.tabs.filter((x) => typeof guestWc[x.id] === 'number');
          const at = Number(value);
          const over = loaded[at < 0 ? loaded.length - 1 : Math.min(at, loaded.length - 1)];
          if (over && over.id !== id) s.moveTab(id, over.id);
        } else if (action === 'pin') {
          s.pinTab(id, value === true);
        } else if (action === 'group') {
          const { key, create } = value as { key: string; create: boolean };
          if (s.tabGroups.some((g) => g.id === key)) s.addTabToGroup(id, key);
          else if (create) s.createTabGroup(id, { id: key, byExtension: true });
        } else if (action === 'ungroup') {
          s.removeTabFromGroup(id);
        } else if (action === 'group-update') {
          const { key, patch } = value as {
            key: string;
            patch: { name?: string; color?: string; collapsed?: boolean };
          };
          const { color, ...rest } = patch;
          s.updateTabGroup(key, { ...rest, ...(isTabGroupColor(color) ? { color } : {}) });
        } else if (action === 'search') {
          const { text, newTab: beside } = value as { text: string; newTab: boolean };
          const url = searchUrl(s.settings, text);
          if (beside) s.newTab(url, { besideId: id });
          else s.updateTab(id, { url });
        }
      }),
    [guestWc],
  );

  useEffect(() => {
    const offState = window.shell?.onPageState?.(({ webContentsId, hung, ...state }) => {
      const id = Object.entries(guestWc).find(([, wc]) => wc === webContentsId)?.[0];
      if (!id) return;
      if (Object.keys(state).length) useStore.getState().updateTab(id, state);
      if (hung) {
        toast(t('toast.pageHung'), {
          id: `hung-${id}`,
          duration: 60_000,
          action: { label: t('toast.pageHungClose'), run: () => closeTab(id) },
        });
      } else if (hung === false) dismissToast(`hung-${id}`);
    });
    const offAct = window.shell?.onExtensionsActivateTab?.((payload) => {
      const id = Number(payload?.webContentsId);
      if (!Number.isFinite(id)) return;
      const entry = Object.entries(guestWc).find(([, wc]) => wc === id);
      if (entry) setActive(entry[0]);
    });
    const offClose = window.shell?.onExtensionsCloseTab?.((payload) => {
      const id = Number(payload?.webContentsId);
      if (!Number.isFinite(id)) return;
      const entry = Object.entries(guestWc).find(([, wc]) => wc === id);
      if (entry) closeTab(entry[0]);
    });
    return () => {
      offState?.();
      offAct?.();
      offClose?.();
    };
  }, [guestWc, setActive, closeTab]);

  useEffect(() => {
    const off = window.shell?.onWindowClosing?.(() => {
      try {
        useStore.getState().pushClosedWindow();
      } catch {}
      void window.shell?.windowClosingAck?.();
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    const unsub = window.shell?.onPermissionAsk?.((req) => {
      const askId = String(req.askId || '');
      if (req.cancel) {
        dismissPermAsk(askId);
        return;
      }
      const ask = {
        askId,
        origin: String(req.origin || ''),
        permission: String(req.permission || ''),
        files: typeof req.files === 'string' ? req.files : undefined,
      };
      setPermQueue((q) => [...q, ask]);
    });
    return () => unsub?.();
  }, []);

  useEffect(() => {
    const unsub = window.shell?.onExtensionsInstallAsk?.((req) => {
      setExtInstallAsk({
        askId: String(req?.askId || ''),
        extensionId: String(req?.extensionId || ''),
        sourceUrl: typeof req?.sourceUrl === 'string' ? req.sourceUrl : '',
        name: typeof req?.name === 'string' ? req.name : '',
      });
    });
    return () => unsub?.();
  }, []);

  useEffect(() => {
    void window.shell?.passwordsIdle?.(shellSettings.passwordsIdleMinutes);
  }, [shellSettings.passwordsIdleMinutes]);

  useLayoutEffect(() => {
    const rules = shellSettings.adblockCustomRules
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    void window.shell
      ?.adblockConfig?.({
        enabled: shellSettings.adblockEnabled,
        network: shellSettings.adblockNetwork,
        cosmetic: shellSettings.adblockCosmetic,
        trackers: shellSettings.adblockTrackers,
        level: shellSettings.adblockLevel || 'standard',
        exceptions: adblockPageExceptions(shellSettings),
        builtinDisabled: shellSettings.adblockBuiltinDisabled || [],
        listsEnabled: shellSettings.adblockListsEnabled,
        customRules: rules,
        updateLists: shellSettings.adblockUpdateLists,
      })
      .then((st) => {
        if (st?.blockedToday != null) setBlockedToday(st.blockedToday);
      });
    void window.shell
      ?.privacyConfig?.({
        enabled: true,
        stripTracking: shellSettings.privacyStripTracking,
        secGpc: shellSettings.privacySecGpc,
        dnt: shellSettings.privacyDnt,
        referrerPolicy: shellSettings.privacyReferrerPolicy,
        thirdPartyCookies: shellSettings.privacyThirdPartyCookies,
        httpsOnly: shellSettings.privacyHttpsOnly,
        chromeUa: shellSettings.privacyChromeUa,
        webRtc: shellSettings.privacyWebRtc,
        fingerprint: shellSettings.privacyFingerprint,
        localNetwork: shellSettings.privacyLocalNetwork,
        siteExceptions: shellSettings.privacySiteExceptions,
        doh: shellSettings.privacyAllowAppNetwork ? shellSettings.privacyDoh : 'off',
        dohCustom: shellSettings.privacyDohCustom,
        adblockUpdateLists:
          shellSettings.privacyAllowAppNetwork && shellSettings.adblockUpdateLists,
        clearOnQuit: shellSettings.privacyClearOnQuit,
        clearOnQuitKeep: shellSettings.privacyClearOnQuitKeep,
        keepSessionCookies: (shellSettings.startupMode || 'session') === 'session',
      })
      .then((cfg) => {
        const used = cfg?.siteExceptions as string[] | undefined;
        const st = useStore.getState();
        if (Array.isArray(used) && used.length < st.settings.privacySiteExceptions.length) {
          st.patchSettings({ privacySiteExceptions: used });
        }
      });
    void window.shell?.historyConfig?.({ retention: shellSettings.historyRetention || '90' });
    void window.shell?.downloadsConfig?.({
      folder: shellSettings.downloadsFolder || undefined,
      askWhere: shellSettings.downloadsAskWhere,
    });
  }, [
    shellSettings.adblockEnabled,
    shellSettings.adblockNetwork,
    shellSettings.adblockCosmetic,
    shellSettings.adblockTrackers,
    shellSettings.adblockCustomRules,
    shellSettings.adblockUpdateLists,
    shellSettings.adblockLevel,
    shellSettings.adblockExceptions,
    shellSettings.adblockBuiltinDisabled,
    shellSettings.adblockListsEnabled,
    shellSettings.privacyStripTracking,
    shellSettings.privacySecGpc,
    shellSettings.privacyDnt,
    shellSettings.privacyReferrerPolicy,
    shellSettings.privacyThirdPartyCookies,
    shellSettings.privacyHttpsOnly,
    shellSettings.privacyChromeUa,
    shellSettings.privacyWebRtc,
    shellSettings.privacyFingerprint,
    shellSettings.privacyLocalNetwork,
    shellSettings.privacySiteExceptions,
    shellSettings.privacyDoh,
    shellSettings.privacyDohCustom,
    shellSettings.privacyAllowAppNetwork,
    shellSettings.privacyClearOnQuit,
    shellSettings.privacyClearOnQuitKeep,
    shellSettings.startupMode,
    shellSettings.historyRetention,
    shellSettings.downloadsFolder,
    shellSettings.downloadsAskWhere,
  ]);

  useEffect(() => {
    const off = window.shell?.onAdblockBlocked?.((n) => setBlockedToday(n));
    return () => off?.();
  }, []);

  useEffect(() => {
    const off = window.shell?.onHttpsWarn?.((payload) => {
      if (payload?.httpUrl)
        setHttpsWarn({ httpUrl: payload.httpUrl, httpsUrl: payload.httpsUrl || '' });
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    const off = window.shell?.onPopupBlocked?.((payload) => {
      if (!payload?.url) return;
      setPopupBlocked({
        url: String(payload.url),
        origin: String(payload.origin || ''),
        webContentsId: Number(payload.webContentsId) || 0,
      });
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    if (shellSettings.torDaemonAutostart) {
      void window.shell?.torDaemonAutostart?.(true);
    }
  }, [shellSettings.torDaemonAutostart]);

  useEffect(() => {
    let applied = false;
    const apply = (payload: {
      mode?: string;
      partition?: string | null;
      restoreTabs?:
        { url: string; title?: string; favicon?: string; navHistory?: unknown }[] | null;
    }) => {
      const m = payload.mode === 'private' || payload.mode === 'tor' ? payload.mode : 'normal';
      setWindowMode(m);
      setWindowPartition(typeof payload.partition === 'string' ? payload.partition : null);
      setWindowBoot({ mode: m, partition: payload.partition });
      if (applied || m === 'normal') return;
      applied = true;
      useStore.setState({ tabs: [], activeId: '', closedTabs: [] });
      setSessionReady(true);
      const handed = (Array.isArray(payload.restoreTabs) ? payload.restoreTabs : []).filter(
        (t) => t && typeof t.url === 'string' && t.url,
      );
      if (m === 'private') {
        document.title = tr('windows.privateTitle');
        if (handed.length) {
          const list = handed.map((t) =>
            tabFromDetached({ url: t.url, title: t.title, favicon: t.favicon }),
          );
          useStore.setState({ tabs: list, activeId: list[0].id });
          useStore.getState().setActive(list[0].id);
        } else {
          useStore.getState().newPrivateTab(HOME_URL);
        }
      } else if (m === 'tor') {
        document.title = 'Tor — Vio';
        void openTorTab(handed[0]?.url);
      }
    };
    void window.shell?.getWindowBoot?.().then((r) => {
      if (r && r.mode && r.mode !== 'normal') apply(r);
    });
    const off = window.shell?.onWindowBoot?.(apply);
    return () => off?.();
  }, [openTorTab, setWindowMode, setWindowPartition, setSessionReady]);

  useEffect(() => {
    const off = window.shell?.onTorProgress?.((ev) => {
      const msg = typeof ev?.message === 'string' ? ev.message : null;
      if (msg) setTorProgress(msg);
    });
    return () => off?.();
  }, [setTorProgress]);

  useEffect(() => {
    const off = window.shell?.onOpenUrl?.((payload) => {
      const url = typeof payload === 'string' ? payload : payload?.url;
      const viaTor = typeof payload === 'object' && Boolean(payload?.tor);
      const viaPrivate = typeof payload === 'object' && Boolean(payload?.private);
      const background = typeof payload === 'object' && Boolean(payload?.background);
      if (!url) return;
      if (typeof payload === 'object' && payload?.beside) {
        void openBeside(url, Boolean(payload.second));
        return;
      }
      if (viaTor) {
        const part = tabs.find((t) => t.mode === 'tor')?.partition;
        if (part) newTorTab({ url, partition: part, background });
        else void openTorTab(url);
        return;
      }
      if (typeof payload === 'object' && payload.window) {
        void window.shell?.newWindow?.({
          boot: viaPrivate ? 'private' : undefined,
          restoreTabs: [{ url }],
        });
        return;
      }
      if (viaPrivate) {
        newTab(url, { private: true, background });
        return;
      }
      newTab(url, {
        background,
        second: typeof payload === 'object' && Boolean(payload?.second),
      });
    });
    return () => off?.();
  }, [newTab, newTorTab, tabs, openTorTab]);
  // Links clicked while the window was being drawn. The next ones come to the listener above.
  useEffect(() => {
    if (getWindowMode() !== 'normal') return;
    void window.shell?.launchUrls?.(true).then((urls) => {
      for (const url of urls) useStore.getState().newTab(url);
    });
  }, []);

  useEffect(() => {
    const off = window.shell?.onContextAction?.((payload) => {
      const action = String(payload?.action || '');
      const url = typeof payload?.url === 'string' ? payload.url : '';
      const text = typeof payload?.text === 'string' ? payload.text : '';
      const tor = Boolean(payload?.tor);
      const priv = Boolean(payload?.private);
      if (action === 'open-private-window' && url) {
        void window.shell?.newWindow?.({ boot: 'private', restoreTabs: [{ url }] });
        return;
      }
      if (action === 'open-window' && url) {
        void window.shell?.newWindow?.({
          boot: priv ? 'private' : undefined,
          restoreTabs: [{ url }],
        });
        return;
      }
      if (action === 'search-selection' && text.trim()) {
        const st = useStore.getState().settings;
        const qUrl = searchUrl(st, text.trim());
        if (tor) {
          const part = useStore.getState().tabs.find((t) => t.mode === 'tor')?.partition;
          if (part) newTorTab({ url: qUrl, partition: part });
          else void openTorTab(qUrl);
        } else {
          newTab(qUrl, { private: priv });
        }
      }
    });
    return () => off?.();
  }, [newTab, newTorTab, openTorTab]);

  useEffect(() => {
    const off = window.shell?.onBrowserNav?.((payload) => {
      if (payload?.dir === 'back' || payload?.dir === 'forward') {
        if (payload.handled) return;
        doBrowserNav(payload.dir, payload.source || 'app-command');
      }
    });
    return () => off?.();
  }, [doBrowserNav]);

  useEffect(() => {
    const off = window.shell?.onCertificateError?.((payload) => {
      if (!payload || typeof payload.webContentsId !== 'number') return;
      setCertRemember(false);
      setCertWarn(payload);
    });
    return () => off?.();
  }, [setCertRemember]);

  return {
    blockedToday,
    setBlockedToday,
    permAsk,
    dismissPermAsk,
    extInstallAsk,
    setExtInstallAsk,
    httpsWarn,
    setHttpsWarn,
    popupBlocked,
    setPopupBlocked,
    certWarn,
    setCertWarn,
  };
}
