import { useEffect } from 'react';
import { getWindowMode } from './windowBoot';
import { isTorTab, useStore, type Tab } from '../store';
import { uid } from '../store/uid';
import { keepGroupsContiguous } from '../store/tabGroupsSlice';

/** What a dragged tab carries. It says nothing about the page: other programs can read it. */
export const TAB_TYPE = 'application/x-vio-tab';

type NavChain = { urlChain: string[]; index: number };
type DetachedTab = Parameters<NonNullable<NonNullable<Window['shell']>['tabDetach']>>[0]['tab'];

function webviewFor(tabId: string): (HTMLElement & { getWebContentsId?: () => number }) | null {
  return document.querySelector(`webview[data-tab-id="${CSS.escape(tabId)}"]`);
}

function wcIdOf(tabId: string): number | null {
  try {
    const id = webviewFor(tabId)?.getWebContentsId?.();
    return typeof id === 'number' ? id : null;
  } catch {
    return null;
  }
}

/** The last tab of a window may only go to another window. */
export function canTearOff(tabId: string): boolean {
  const st = useStore.getState();
  const tab = st.tabs.find((t) => t.id === tabId);
  return Boolean(tab && (st.tabs.length > 1 || /^https?:/i.test(tab.url)));
}

/** Hand the tab to main; on success it leaves this window (not added to the closed stack). */
export async function tearOffTab(tabId: string, screenX: number, screenY: number) {
  if (!canTearOff(tabId)) return;
  const tab = useStore.getState().tabs.find((t) => t.id === tabId);
  if (!tab || !window.shell?.tabDetach) return;
  const last = useStore.getState().tabs.length === 1;
  let navHistory: NavChain | null = null;
  if (!isTorTab(tab) && !tab.discarded) {
    const id = wcIdOf(tab.id);
    if (id != null) {
      try {
        const nh = await window.shell.sessionNavHistory?.(id);
        if (nh?.urlChain && nh.urlChain.length > 1) {
          navHistory = { urlChain: nh.urlChain, index: nh.index ?? nh.urlChain.length - 1 };
        }
      } catch {}
    }
  }
  const res = await window.shell.tabDetach({
    tab: {
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      second: tab.second,
      navHistory,
      mode: tab.mode ?? 'normal',
    },
    webContentsId: wcIdOf(tab.id) ?? undefined,
    last,
    screenX,
    screenY,
  });
  if (window.shell.systemTabDrag) void window.shell.tabDrag?.(false);
  if (!res?.ok) return;
  useStore.getState().closeTab(tabId, { skipClosedStack: true });
  if (last) window.close();
}

export function tabFromDetached(d: DetachedTab): Tab {
  return {
    id: uid(),
    url: d.url,
    title: d.title || d.url,
    favicon: d.favicon,
    pinned: false,
    second: d.second,
    mode: getWindowMode() === 'private' ? 'private' : 'normal',
    lastActiveAt: Date.now(),
    discarded: false,
  };
}

function insertReceived(d: DetachedTab, x: number) {
  const st = useStore.getState();
  const tab = tabFromDetached(d);
  const els = [...document.querySelectorAll<HTMLElement>('.tabs .tab')];
  const ids = els.map((el) => el.dataset.tabId || '');
  let index = st.tabs.length;
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect();
    if (x < r.left + r.width / 2) {
      const at = st.tabs.findIndex((t) => t.id === ids[i]);
      if (at >= 0) index = at;
      break;
    }
  }
  // Never between pinned tabs.
  const firstUnpinned = st.tabs.findIndex((t) => !t.pinned);
  if (firstUnpinned >= 0 && index < firstUnpinned) index = firstUnpinned;
  const next = [...st.tabs];
  next.splice(index, 0, tab);
  useStore.setState({ tabs: keepGroupsContiguous(next), view: 'browser' });
  useStore.getState().setActive(tab.id);
}

export function useTabReceive() {
  useEffect(
    () =>
      window.shell?.onTabReceive?.((p) => {
        if (!p.tab || typeof p.tab.url !== 'string') return;
        insertReceived(p.tab, Number(p.x) || 0);
      }),
    [],
  );
  // A tab of another window is being dragged over this one.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(TAB_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(TAB_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      void window.shell?.tabDrop?.(e.clientX);
    };
    const set = (on: boolean) => {
      document.documentElement.classList.toggle('tab-dragging', on);
      const change = on ? 'addEventListener' : 'removeEventListener';
      window[change]('dragenter', over as EventListener, true);
      window[change]('dragover', over as EventListener, true);
      window[change]('drop', drop as EventListener, true);
    };
    const off = window.shell?.onTabDrag?.(set);
    // The window it came from may be gone before it says that the drag is over.
    const press = () => set(false);
    if (window.shell?.systemTabDrag) window.addEventListener('pointerdown', press, true);
    return () => {
      off?.();
      window.removeEventListener('pointerdown', press, true);
      set(false);
    };
  }, []);
}
