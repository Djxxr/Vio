import { useCallback, useEffect, useRef, useState } from 'react';
import { buildSessionSnapshot, withPagesSince } from '../lib/sessionSnapshot';
import { clampRatio, isTabGroupColor, isTorTab, useStore, type Tab, type TabGroup } from '../store';

type SavedSession = NonNullable<Awaited<ReturnType<NonNullable<Window['shell']>['sessionLoad']>>>;

export type UseSessionPersistArgs = {
  windowMode: 'normal' | 'private' | 'tor';
};

function tabsFromSaved(saved: SavedSession, opts?: { discardInactive?: boolean }) {
  const lazy =
    opts?.discardInactive !== false && useStore.getState().settings.perfLazyTabs !== false;
  return saved.tabs.map((t) => ({
    id: t.id,
    url: t.url,
    title: t.title,
    favicon: t.favicon,
    pinned: Boolean(t.pinned),
    second: t.second,
    groupId: t.groupId,
    navHistory: t.navHistory || null,
    mode: 'normal' as const,
    discarded: lazy && t.id !== saved.activeId,
  }));
}

/** `later`: the answer came after a while, so pages opened since then stay, with their groups. */
function restoreSession(saved: SavedSession, later = false) {
  const groups: TabGroup[] = (saved.groups || [])
    .filter((g) => g && typeof g.id === 'string')
    .map((g) => ({
      id: g.id,
      name: String(g.name || ''),
      color: isTabGroupColor(g.color) ? g.color : 'grey',
      collapsed: Boolean(g.collapsed),
    }));
  const { tabGroups, splits, closedTabs } = useStore.getState();
  useStore.getState().setTabGroups(later ? [...groups, ...tabGroups] : groups);
  const st = useStore.getState();
  st.restoreSessionTabs(
    tabsFromSaved(saved),
    saved.activeId,
    [...(later ? closedTabs : []), ...(saved.closedTabs || [])],
    later,
  );
  st.setSplits([
    ...(saved.splits || []).map((x) => ({ ...x, ratio: clampRatio(x.ratio) })),
    ...(later ? splits : []),
  ]);
}

export function useSessionPersist({ windowMode }: UseSessionPersistArgs) {
  const [crashOffer, setCrashOffer] = useState(false);
  const sessionBooted = useRef(false);
  /** Boot snapshot, autosave must not overwrite it before the user clicks Restore. */
  const pendingCrashRef = useRef<SavedSession | null>(null);
  const crashOfferRef = useRef(false);

  const tabs = useStore((s) => s.tabs);
  const tabGroups = useStore((s) => s.tabGroups);
  const splits = useStore((s) => s.splits);
  const activeId = useStore((s) => s.activeId);
  const closedTabs = useStore((s) => s.closedTabs);
  const sessionReady = useStore((s) => s.sessionReady);
  const restoreSessionTabs = useStore((s) => s.restoreSessionTabs);
  const setSessionReady = useStore((s) => s.setSessionReady);

  useEffect(() => {
    if (sessionBooted.current) return;
    sessionBooted.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const boot = await window.shell?.getWindowBoot?.();
        if (cancelled) return;
        if (boot?.mode === 'private' || boot?.mode === 'tor') {
          setSessionReady(true);
          return;
        }
        if (Array.isArray(boot?.restoreTabs) && boot.restoreTabs.length) {
          const lazy = useStore.getState().settings.perfLazyTabs !== false;
          const bootTabs = boot.restoreTabs.map((t, i) => ({
            id: Math.random().toString(36).slice(2, 10),
            url: t.url,
            title: t.title || t.url,
            favicon: t.favicon,
            pinned: Boolean(t.pinned),
            second: t.second,
            navHistory: (t.navHistory as Tab['navHistory']) || null,
            mode: 'normal' as const,
            discarded: lazy && i !== 0,
            lastActiveAt: Date.now(),
          }));
          restoreSessionTabs(bootTabs, bootTabs[0]?.id || null, []);
          setSessionReady(true);
          return;
        }
        // The saved tabs belong to the first window. Another one starts empty, not as its copy.
        if (boot?.secondary) {
          setSessionReady(true);
          return;
        }
        const status = await window.shell?.sessionStatus?.();
        const saved = await window.shell?.sessionLoad?.();
        if (cancelled) return;
        const mode = useStore.getState().settings.startupMode || 'session';
        const pages = String(useStore.getState().settings.startupPages || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        if (status?.dirtyExit && saved?.tabs?.length && mode === 'session') {
          // Freeze the snapshot and do not set sessionReady, otherwise the debounce overwrites
          // session.json with an empty “New tab” before the user clicks Restore. Pages opened before that
          // are saved next to the old ones.
          pendingCrashRef.current = saved;
          crashOfferRef.current = true;
          setCrashOffer(true);
          // The link that started Vio does not wait for the answer.
          const link = await window.shell?.launchUrl?.();
          if (link) useStore.getState().newTab(link);
          return;
        }

        if (mode === 'session' && saved?.tabs?.length) {
          restoreSession(saved);
          return;
        }

        if (mode === 'pages' && pages.length) {
          const lazy = useStore.getState().settings.perfLazyTabs !== false;
          const pageTabs = pages.map((url, i) => ({
            id: Math.random().toString(36).slice(2, 10),
            url,
            title: url,
            mode: 'normal' as const,
            pinned: false,
            discarded: lazy && i !== 0,
            lastActiveAt: Date.now(),
          }));
          restoreSessionTabs(pageTabs, pageTabs[0].id, saved?.closedTabs || []);
          return;
        }

        if (saved?.closedTabs?.length) {
          useStore.getState().setClosedTabs(saved.closedTabs);
        }
        setSessionReady(true);
      } catch {
        setSessionReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [restoreSessionTabs, setSessionReady]);

  const persistSessionNow = useCallback(async () => {
    if (windowMode === 'private' || windowMode === 'tor') return;
    const st = useStore.getState();
    const waiting = crashOfferRef.current ? pendingCrashRef.current : null;
    if (!st.sessionReady && !waiting) return;
    const snap = buildSessionSnapshot(st.tabs, st.activeId, st.closedTabs, st.tabGroups, st.splits);
    const data = waiting ? withPagesSince(waiting, snap) : snap;
    if (data) await window.shell?.sessionSave?.(data);
  }, [windowMode]);

  const acceptCrashRestore = useCallback(() => {
    const saved = pendingCrashRef.current;
    pendingCrashRef.current = null;
    crashOfferRef.current = false;
    setCrashOffer(false);
    void window.shell?.sessionDismissCrash?.();
    // Not sessionMarkClean, that is for a real clean quit; otherwise we weaken crash detection for this
    // session.
    if (saved?.tabs?.length) {
      restoreSession(saved, true);
    } else {
      setSessionReady(true);
    }
  }, [setSessionReady]);

  const declineCrashRestore = useCallback(() => {
    pendingCrashRef.current = null;
    crashOfferRef.current = false;
    setCrashOffer(false);
    void (async () => {
      await window.shell?.sessionClear?.();
      void window.shell?.sessionDismissCrash?.();
      setSessionReady(true);
    })();
  }, [setSessionReady]);

  useEffect(() => {
    if (!sessionReady && !crashOffer) return;
    const t = setTimeout(() => {
      void persistSessionNow();
    }, 1000);
    return () => clearTimeout(t);
  }, [tabs, tabGroups, splits, activeId, closedTabs, sessionReady, crashOffer, persistSessionNow]);

  // Flush on page hide / before unload
  useEffect(() => {
    const flush = () => {
      void persistSessionNow();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, [persistSessionNow]);

  return {
    crashOffer,
    setCrashOffer,
    acceptCrashRestore,
    declineCrashRestore,
    persistSessionNow,
  };
}
