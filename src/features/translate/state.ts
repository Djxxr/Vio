import { useSyncExternalStore } from 'react';
import { getUiLocale } from '../../i18n/core';
import { useStore } from '../../store';

export type PageLanguage = {
  webContentsId: number;
  host: string;
  from: string;
  to: string;
  /** How much of the language has to be downloaded first. */
  bytes: number;
  state: 'offer' | 'downloading' | 'on' | 'error';
  done?: number;
  total?: number;
};

const pages = new Map<string, PageLanguage>();
/** Tabs where the person asked for a translation: it goes on with the next pages of that site. */
const following = new Map<string, string>();
const listeners = new Set<() => void>();
const followKey = (p: PageLanguage) => `${p.host} ${p.from}`;

function put(tabId: string, page: PageLanguage | null) {
  if (page) pages.set(tabId, page);
  else if (!pages.delete(tabId)) return;
  for (const fn of listeners) fn();
}

function change(tabId: string, webContentsId: number, patch: Partial<PageLanguage>) {
  const page = pages.get(tabId);
  if (page?.webContentsId === webContentsId) put(tabId, { ...page, ...patch });
}

export const usePageLanguage = (tabId: string) =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => pages.get(tabId),
  );

export const pageLanguage = (tabId: string) => pages.get(tabId);

/** Another page is on its way. */
export const forgetPageLanguage = (tabId: string) => put(tabId, null);

/** Finds the language of a loaded page, on this computer. */
export async function lookAtLanguage(tabId: string, webContentsId: number, url: string) {
  const { translateOffer, translateNever } = useStore.getState().settings;
  if (!translateOffer || !/^https?:/i.test(url)) return;
  const { host, hostname } = new URL(url);
  if (translateNever.includes(hostname)) return;
  const found = await window.shell
    ?.translateDetect?.(webContentsId, getUiLocale())
    .catch(() => null);
  const now = useStore.getState().tabs.find((t) => t.id === tabId);
  if (!found || !now || !URL.canParse(now.url) || new URL(now.url).host !== host) return;
  put(tabId, { webContentsId, host: hostname, ...found, state: 'offer' });
}

export function startTranslation(tabId: string) {
  const page = pages.get(tabId);
  if (!page || page.state === 'on' || page.state === 'downloading') return;
  following.set(tabId, followKey(page));
  if (page.bytes)
    change(tabId, page.webContentsId, { state: 'downloading', done: 0, total: page.bytes });
  void window.shell
    ?.translateStart?.(page.webContentsId, { from: page.from, to: page.to })
    .then((res) => {
      if (res?.ok) change(tabId, page.webContentsId, { bytes: 0 });
      else if (res?.error === 'cancelled') change(tabId, page.webContentsId, { state: 'offer' });
      else if (res?.error !== 'gone') change(tabId, page.webContentsId, { state: 'error' });
    });
}

export function showOriginal(tabId: string) {
  const page = pages.get(tabId);
  following.delete(tabId);
  if (!page) return;
  void window.shell?.translateStop?.(page.webContentsId);
  change(tabId, page.webContentsId, { state: 'offer' });
}

export function cancelLanguage(tabId: string) {
  const page = pages.get(tabId);
  following.delete(tabId);
  if (page) void window.shell?.translateCancel?.({ from: page.from, to: page.to });
}

/** By itself only after the person asked for it: for the language, or on this site before. */
export function wantsTranslation(tabId: string, page: PageLanguage) {
  if (page.state !== 'offer') return false;
  const { translateAlways } = useStore.getState().settings;
  return translateAlways.includes(page.from) || following.get(tabId) === followKey(page);
}

window.shell?.onTranslateState?.((ev) => {
  for (const [tabId, page] of pages) {
    if (page.webContentsId !== ev.id) continue;
    const { id: _, ...patch } = ev;
    change(tabId, ev.id, patch);
  }
});
