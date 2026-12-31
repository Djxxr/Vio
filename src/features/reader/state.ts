import { create } from 'zustand';
import { t } from '../../i18n/core';
import { webContentsIdOf } from '../../lib/tabWebview';
import { toast } from '../../lib/toast';
import { useStore } from '../../store';

export type ReaderNode =
  | string
  | {
      t: string;
      c?: ReaderNode[];
      href?: string;
      src?: string;
      alt?: string;
      width?: number;
      height?: number;
      colspan?: number;
      rowspan?: number;
    };

export type Article = {
  title: string;
  byline: string;
  site: string;
  lang: string;
  words: number;
  body: ReaderNode[];
};

type OpenArticle = Article & { url: string; webContentsId: number; scroll: number };

type ReaderState = {
  /** Tab -> address of its page that is an article. */
  readable: Record<string, string>;
  open: Record<string, OpenArticle>;
};

export const useReader = create<ReaderState>(() => ({ readable: {}, open: {} }));

const without = <T>(map: Record<string, T>, id: string) => {
  if (!(id in map)) return map;
  const { [id]: _gone, ...rest } = map;
  return rest;
};

export async function lookForArticle(tabId: string, url: string) {
  if (useReader.getState().readable[tabId] === url) return;
  const id = webContentsIdOf(tabId);
  const yes = id != null && (await window.shell?.readerCheck?.(id));
  // The answer is about the page that was asked, and it may be gone by now.
  if (webContentsIdOf(tabId) !== id) return;
  useReader.setState((s) => ({
    readable: yes ? { ...s.readable, [tabId]: url } : without(s.readable, tabId),
  }));
}

/** Another page is on its way, or the tab is closed. */
export function forgetArticle(tabId: string) {
  const s = useReader.getState();
  if (!(tabId in s.readable) && !(tabId in s.open)) return;
  useReader.setState({ readable: without(s.readable, tabId), open: without(s.open, tabId) });
}

export async function openReader(tabId: string, url: string): Promise<boolean> {
  const id = webContentsIdOf(tabId);
  const article = id == null ? null : await window.shell?.readerArticle?.(id);
  if (!article || id == null || webContentsIdOf(tabId) !== id) return false;
  useReader.setState((s) => ({
    open: { ...s.open, [tabId]: { ...article, url, webContentsId: id, scroll: 0 } },
  }));
  return true;
}

export const closeReader = (tabId: string) =>
  useReader.setState((s) => ({ open: without(s.open, tabId) }));

export const keepScroll = (tabId: string, scroll: number) =>
  useReader.setState((s) =>
    s.open[tabId] ? { open: { ...s.open, [tabId]: { ...s.open[tabId], scroll } } } : s,
  );

/** The button, F9 and the command do the same. */
export async function toggleReader(tabId: string) {
  if (useReader.getState().open[tabId]) return closeReader(tabId);
  const url = useStore.getState().tabs.find((x) => x.id === tabId)?.url ?? '';
  if (!/^https?:/i.test(url)) return;
  if (!(await openReader(tabId, url))) toast(t('reader.failed'));
}
