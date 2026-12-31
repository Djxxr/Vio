import { useCallback, useEffect, useRef, useState } from 'react';
import { buildSessionSnapshot, withPagesSince } from '../lib/sessionSnapshot';
import { restoreSession, sessionBoot, type SavedSession } from '../lib/sessionBoot';
import { useStore } from '../store';

export type UseSessionPersistArgs = {
  windowMode: 'normal' | 'private' | 'tor';
};

export function useSessionPersist({ windowMode }: UseSessionPersistArgs) {
  const [crashOffer, setCrashOffer] = useState(false);
  /** Boot snapshot, autosave must not overwrite it before the user clicks Restore. */
  const pendingCrashRef = useRef<SavedSession | null>(null);
  const crashOfferRef = useRef(false);

  const tabs = useStore((s) => s.tabs);
  const tabGroups = useStore((s) => s.tabGroups);
  const splits = useStore((s) => s.splits);
  const activeId = useStore((s) => s.activeId);
  const closedTabs = useStore((s) => s.closedTabs);
  const sessionReady = useStore((s) => s.sessionReady);
  const setSessionReady = useStore((s) => s.setSessionReady);

  useEffect(() => {
    let gone = false;
    void sessionBoot().then((saved) => {
      if (gone || !saved) return;
      // Until the answer sessionReady stays off, otherwise the debounce overwrites session.json with an
      // empty “New tab” before the user clicks Restore. Pages opened before that are saved next to the
      // old ones.
      pendingCrashRef.current = saved;
      crashOfferRef.current = true;
      setCrashOffer(true);
    });
    return () => {
      gone = true;
    };
  }, []);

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
