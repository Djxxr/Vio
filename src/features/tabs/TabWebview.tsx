import { memo, useCallback, useEffect, useRef } from 'react';
import { focusPage } from '../../lib/tabWebview';
import { t } from '../../i18n/core';
import { hostFromPageUrl, zoomFactorForHost } from '../../lib/pageHost';
import { tabPartition } from '../../lib/tabPartition';
import { pageScrollbarCss } from '../../lib/page-scrollbars';
import { atMost } from '../../lib/atMost';
import { letterFavicon } from '../../lib/favicon';
import { registerDiscardGuest, restoreTabScrollY } from '../../lib/tabDiscard';
import { noteTabMedia } from '../media/mediaPlayers';
import { noteTabLoading } from '../omnibox/tabLoading';
import { forgetPageLanguage, lookAtLanguage } from '../translate/state';
import { forgetArticle } from '../reader/state';
import { forgetNav, navOf } from '../../lib/webNav';
import { closeAutofillMenu, onAutofillMessage, sendAutofillConfig } from '../passwords';
import type { SaveOffer } from '../../lib/saveOffer';
import { applyCinemaGlow } from '../../lib/cinemaGlow';
import {
  HOME_URL,
  isShownTab,
  TOR_HOME_URL,
  ABOUT_URL,
  useStore,
  type SplitSide,
  type Tab,
  type ThemeId,
} from '../../store';

type AutofillMessage = Parameters<typeof onAutofillMessage>[2];

export type WebviewEl = HTMLElement & {
  src: string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  reloadIgnoringCache?: () => void;
  isLoading?: () => boolean;
  stop?: () => void;
  getURL: () => string;
  getTitle: () => string;
  getWebContentsId?: () => number;
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>;
  insertCSS: (css: string) => Promise<string>;
  removeInsertedCSS?: (key: string) => Promise<void>;
  send: (channel: string, ...args: unknown[]) => void;
  setZoomFactor?: (f: number) => void;
  getZoomFactor?: () => number;
  print?: () => void;
  openDevTools?: () => void;
  findInPage?: (text: string, opts?: object) => number;
  stopFindInPage?: (action: string) => void;
  addEventListener: (type: string, listener: (...args: unknown[]) => void) => void;
  removeEventListener: (type: string, listener: (...args: unknown[]) => void) => void;
};

const pendingTyped = new Set<string>();

export function markTypedUrl(url: string) {
  try {
    const u = new URL(url);
    u.hash = '';
    pendingTyped.add(u.href);
  } catch {}
}

function consumeTypedUrl(url: string) {
  try {
    const u = new URL(url);
    u.hash = '';
    if (pendingTyped.delete(u.href)) return true;
    const alt = u.href.endsWith('/') ? u.href.slice(0, -1) : `${u.href}/`;
    if (pendingTyped.delete(alt)) return true;
  } catch {}
  return false;
}

const recentVisitAt = new Map<string, number>();

function visitKey(url: string) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return '';
  }
}

export function recordVisitFromTab(
  tab: Tab,
  url: string,
  title: string,
  opts?: { typed?: boolean; soft?: boolean },
) {
  if (tab.mode === 'tor') return;
  const key = visitKey(url);
  if (!key) return;
  const now = Date.now();
  if (opts?.soft) {
    void window.shell?.historyRecordVisit?.({ url: key, title, soft: true, tor: false });
    return;
  }
  const prev = recentVisitAt.get(key) || 0;
  if (now - prev < 2500) {
    void window.shell?.historyRecordVisit?.({ url: key, title, soft: true, tor: false });
    return;
  }
  recentVisitAt.set(key, now);
  void window.shell?.historyRecordVisit?.({
    url: key,
    title,
    typed: opts?.typed || consumeTypedUrl(url),
    soft: false,
    tor: false,
  });
}

function isGoogleAccountsPage(url: string) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'accounts.google.com' || h.endsWith('.accounts.google.com');
  } catch {
    return false;
  }
}

const SHOW_EVERY_MS = 200;
const TITLE_MAX = 300;
/** A bigger picture is no icon, and every one of them is saved with the session. */
const ICON_MAX = 300_000;
const shortTitle = (title: unknown) => String(title || '').slice(0, TITLE_MAX);

async function injectPageScripts(el: WebviewEl, pageUrl: string) {
  try {
    if (isGoogleAccountsPage(pageUrl)) return;
    const js = (await window.shell?.adblockPageScript?.(pageUrl)) ?? '';
    if (js) await el.executeJavaScript(js);
  } catch {}
}

const PAGE_IS_DARK = `(() => {
  const own = getComputedStyle(document.documentElement).colorScheme;
  const meta = document.querySelector('meta[name="color-scheme" i]');
  const scheme = own === 'normal' ? (meta ? meta.content : '') : own;
  return scheme.includes('dark') &&
    (!scheme.includes('light') || matchMedia('(prefers-color-scheme: dark)').matches);
})()`;

/** A page that sets no background counts on the browser: white, or dark if it says it can be dark.
 *  Over the background of the Vio theme its black text would be lost. */
async function layGround(el: WebviewEl, pageUrl: string) {
  if (isGoogleAccountsPage(pageUrl)) return;
  try {
    const dark = await el.executeJavaScript(PAGE_IS_DARK);
    el.style.backgroundColor = dark ? '#121212' : '#fff';
  } catch {}
}

/** Electron reads this once, when the page is created. */
function pagePreferences() {
  const least = Math.trunc(Number(useStore.getState().settings.minFontSize)) || 0;
  const base = 'contextIsolation=yes,sandbox=yes,nativeWindowOpen=yes,spellcheck=yes';
  return least > 0 && least <= 24 ? `${base},minimumFontSize=${least}` : base;
}

function TabWebviewInner({
  tab,
  active,
  side,
  alive,
  onNav,
  onSaveOffer,
  onGuestMeta,
  zoomFactors,
  onZoomWheel,
  onFoundInPage,
  onLoadFailed,
  onHtmlFullscreen,
  darkPageScrollbars,
  youtubeGlow,
  appTheme,
  onMediaState,
  onBrowserNav,
  onLinkPreview,
}: {
  tab: Tab;
  active: boolean;
  /** The half of the window it has when two pages stand side by side. */
  side?: SplitSide;
  alive: boolean;
  onNav: (canBack: boolean, canForward: boolean, url: string, title: string) => void;
  onSaveOffer: (offer: SaveOffer) => void;
  onGuestMeta?: (tabId: string, webContentsId: number | null) => void;
  zoomFactors: Record<string, number>;
  onZoomWheel?: (deltaY: number, url: string) => void;
  onFoundInPage?: (result: { activeMatchOrdinal?: number; matches?: number }) => void;
  onLoadFailed?: (payload: {
    errorCode: number;
    description: string;
    url: string;
    kind?: 'crash' | 'network';
  }) => void;
  onHtmlFullscreen?: (active: boolean) => void;
  darkPageScrollbars: boolean;
  youtubeGlow: boolean;
  appTheme: ThemeId;
  onMediaState?: (state: { hasVideo: boolean; playing: boolean }) => void;
  onBrowserNav?: (dir: 'back' | 'forward', source?: string) => void;
  onLinkPreview?: (
    msg: { type: 'show'; url: string; x: number; y: number } | { type: 'hide' | 'leave' },
  ) => void;
}) {
  const ref = useRef<WebviewEl | null>(null);
  /** Latest tab.url for one-shot src init, never bind src={tab.url} (YT miniplayer SPA). */
  const tabUrlRef = useRef(tab.url);
  tabUrlRef.current = tab.url;
  const scrollbarCssKeyRef = useRef<string | null>(null);
  /** Full navigation generation, in-page SPA navigations must not re-run scrollbars / page scripts. */
  const docGenRef = useRef(0);
  const scrollbarsGenRef = useRef(-1);
  const pageScriptsGenRef = useRef(-1);
  /** The page itself is loading. Frames inside it (ads, embeds) also send start and stop events. */
  const pageLoadingRef = useRef(false);
  const updateTab = useStore((s) => s.updateTab);

  /** Set src only once per webview element. */
  const bindWebviewRef = useCallback(
    (node: HTMLElement | null) => {
      const el = node as unknown as WebviewEl | null;
      ref.current = el;
      if (!el) {
        registerDiscardGuest(tab.id, null);
        return;
      }
      registerDiscardGuest(tab.id, el);
      const flag = el as unknown as { __djxxrSrcInit?: boolean };
      if (flag.__djxxrSrcInit) return;
      flag.__djxxrSrcInit = true;
      try {
        el.src = tabUrlRef.current;
      } catch {}
    },
    [tab.id],
  );

  useEffect(() => {
    return () => {
      registerDiscardGuest(tab.id, null);
      noteTabLoading(tab.id, false);
      forgetPageLanguage(tab.id);
      forgetArticle(tab.id);
      forgetNav(tab.id);
      pageRef.current = { url: '', title: '' };
    };
  }, [tab.id]);
  const onNavRef = useRef(onNav);
  const onSaveOfferRef = useRef(onSaveOffer);
  const onGuestMetaRef = useRef(onGuestMeta);
  const onZoomWheelRef = useRef(onZoomWheel);
  const onFoundInPageRef = useRef(onFoundInPage);
  const onLoadFailedRef = useRef(onLoadFailed);
  const onHtmlFullscreenRef = useRef(onHtmlFullscreen);
  const onMediaStateRef = useRef(onMediaState);
  const onBrowserNavRef = useRef(onBrowserNav);
  const onLinkPreviewRef = useRef(onLinkPreview);
  onNavRef.current = onNav;
  onSaveOfferRef.current = onSaveOffer;
  onGuestMetaRef.current = onGuestMeta;
  onZoomWheelRef.current = onZoomWheel;
  onFoundInPageRef.current = onFoundInPage;
  onLoadFailedRef.current = onLoadFailed;
  onHtmlFullscreenRef.current = onHtmlFullscreen;
  onMediaStateRef.current = onMediaState;
  onBrowserNavRef.current = onBrowserNav;
  onLinkPreviewRef.current = onLinkPreview;

  const applyPageScrollbars = useCallback(
    async (el: WebviewEl) => {
      const dropKey = async () => {
        const key = scrollbarCssKeyRef.current;
        if (!key) return;
        scrollbarCssKeyRef.current = null;
        try {
          await el.removeInsertedCSS?.(key);
        } catch {}
      };
      if (tab.mode === 'tor' || !darkPageScrollbars) {
        await dropKey();
        return;
      }
      const css = pageScrollbarCss(appTheme);
      await dropKey();
      try {
        scrollbarCssKeyRef.current = await el.insertCSS(css);
      } catch {}
    },
    [tab.mode, darkPageScrollbars, appTheme],
  );

  const glowRef = useRef(youtubeGlow);
  useEffect(() => {
    const changed = glowRef.current !== youtubeGlow;
    glowRef.current = youtubeGlow;
    if (changed && ref.current) applyCinemaGlow(ref.current, tab, youtubeGlow);
  }, [youtubeGlow, tab]);

  // Every question to the webview stops the whole window until the main process answers, so what the
  // events already told is kept here, also when another tab comes to the front.
  const pageRef = useRef({ url: '', title: '' });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const page = pageRef.current;
    const pageUrl = () => {
      if (!page.url) page.url = el.getURL();
      return page.url;
    };
    const show = (navigated: boolean) => {
      try {
        const url = pageUrl();
        const untitled = t('tabs.untitled');
        const title = page.title || untitled;
        const cur = useStore.getState().tabs.find((x) => x.id === tab.id);
        const patch: Partial<Tab> = {};
        if (!cur || cur.url !== url) patch.url = url;
        if (!cur || cur.title !== title) patch.title = title;
        // Do not bump lastActiveAt here, that forced store updates on every did-stop-loading / title
        // event and re-rendered the whole chrome.
        if (Object.keys(patch).length) updateTab(tab.id, patch);
        if (navigated) forgetNav(tab.id);
        if (active && navigated) {
          const { back, forward } = navOf(tab.id, el);
          onNavRef.current(back, forward, url, title);
        }
        if (
          tab.mode !== 'tor' &&
          title &&
          title !== '…' &&
          title !== untitled &&
          /^https?:/i.test(url)
        ) {
          recordVisitFromTab(tab, url, title, { soft: true });
        }
      } catch {}
    };
    // Back and forward can change without a new page: a frame inside it went somewhere. True at first as
    // well, since a page can be there before anyone listens.
    let frameMoved = true;
    /** The address from the event. Only the page itself knows how its source is called. */
    const addressOf = (raw: unknown) => {
      const { url = '' } = raw as { url?: string };
      const shown = useStore.getState().tabs.find((x) => x.id === tab.id)?.url ?? '';
      return /^https?:/i.test(url) && !/^view-source:/i.test(shown) ? url : el.getURL();
    };
    const sync = (navigated = true) => {
      try {
        page.title = shortTitle(el.getTitle());
      } catch {
        return;
      }
      show(navigated);
    };
    const onInPage = (raw: unknown) => {
      if ((raw as { isMainFrame?: boolean }).isMainFrame === false) {
        onFrame(raw);
        return;
      }
      page.url = addressOf(raw);
      sync();
    };
    const askFrames = atMost<string>(1000, () => {
      if (!pageLoadingRef.current && frameMoved) show(true);
      frameMoved = false;
    });
    const onFrame = (raw: unknown) => {
      const { isMainFrame, url = '' } = raw as { isMainFrame?: boolean; url?: string };
      if (isMainFrame) return;
      frameMoved = true;
      if (!pageLoadingRef.current) askFrames(url);
    };
    const showTitle = atMost<string>(SHOW_EVERY_MS, () => show(false));
    const onTitle = (raw: unknown) => {
      page.title = shortTitle((raw as { title?: string }).title);
      showTitle(page.title);
    };

    const onCommitted = (raw: unknown) => {
      frameMoved = false;
      page.url = addressOf(raw);
      sync();
      if (tab.mode !== 'tor') recordVisitFromTab(tab, page.url, page.title);
    };

    let looked = -1;
    const onFinish = () => {
      void layGround(el, pageUrl());
      const wcId = el.getWebContentsId?.();
      if (tab.mode !== 'tor' && wcId && looked !== docGenRef.current) {
        looked = docGenRef.current;
        void lookAtLanguage(tab.id, wcId, pageUrl());
      }
      try {
        if (tab.mode !== 'tor') {
          // Catches navigations that finished before did-navigate listener was attached
          recordVisitFromTab(tab, pageUrl(), page.title || el.getTitle() || '');
        }
      } catch {}
      // Restore scroll after wake from discard (one-shot).
      const cur = useStore.getState().tabs.find((t) => t.id === tab.id);
      const y = cur?.scrollY;
      if (typeof y === 'number' && y > 0) {
        void restoreTabScrollY(el, y).then(() => {
          updateTab(tab.id, { scrollY: undefined });
        });
      }
    };

    const onStartNavigation = (raw: unknown) => {
      const ev = raw as { isMainFrame?: boolean; isInPlace?: boolean };
      if (ev.isMainFrame === false || ev.isInPlace) return;
      docGenRef.current += 1;
      pageLoadingRef.current = true;
      noteTabLoading(tab.id, true);
      forgetPageLanguage(tab.id);
      forgetArticle(tab.id);
      scrollbarsGenRef.current = -1;
      pageScriptsGenRef.current = -1;
    };

    const reportGuest = () => {
      try {
        const id = el.getWebContentsId?.() ?? null;
        onGuestMetaRef.current?.(tab.id, typeof id === 'number' ? id : null);
      } catch {
        onGuestMetaRef.current?.(tab.id, null);
      }
    };

    let zoomed = '';
    const applyStoredZoom = () => {
      try {
        const factor = zoomFactorForHost(zoomFactors, hostFromPageUrl(pageUrl()));
        const now = `${docGenRef.current} ${factor}`;
        if (zoomed === now) return;
        el.setZoomFactor?.(factor);
        zoomed = now;
      } catch {}
    };

    const onReady = () => {
      if (glowRef.current) applyCinemaGlow(el, tab, true);
      reportGuest();
      applyStoredZoom();
      void layGround(el, pageUrl());
      const gen = docGenRef.current;
      if (pageScriptsGenRef.current !== gen) {
        pageScriptsGenRef.current = gen;
        try {
          void injectPageScripts(el, pageUrl());
        } catch {}
      }
      if (scrollbarsGenRef.current !== gen) {
        scrollbarsGenRef.current = gen;
        void applyPageScrollbars(el);
      }
    };

    const onNavigateZoom = () => {
      applyStoredZoom();
      const cur = useStore.getState().tabs.find((t) => t.id === tab.id);
      if (cur?.loadError) updateTab(tab.id, { loadError: null });
    };

    const onFound = (raw: unknown) => {
      if (!active) return;
      const ev = raw as {
        result?: { activeMatchOrdinal?: number; matches?: number; finalUpdate?: boolean };
      };
      if (ev.result) onFoundInPageRef.current?.(ev.result);
    };

    const onFailLoad = (raw: unknown) => {
      const ev = raw as {
        errorCode?: number;
        errorDescription?: string;
        validatedURL?: string;
        isMainFrame?: boolean;
      };
      if (!ev.isMainFrame || ev.errorCode === -3) return;
      onLoadFailedRef.current?.({
        errorCode: ev.errorCode ?? 0,
        description: String(ev.errorDescription || ''),
        url: String(ev.validatedURL || tab.url),
        kind: 'network',
      });
    };

    const onCrashed = () => {
      let url = tab.url;
      try {
        url = el.getURL?.() || tab.url;
      } catch {}
      onLoadFailedRef.current?.({
        errorCode: -9001,
        description: t('tabs.renderProcessGone'),
        url,
        kind: 'crash',
      });
    };

    const onRenderGone = (raw: unknown) => {
      const ev = raw as { reason?: string };
      let url = tab.url;
      try {
        url = el.getURL?.() || tab.url;
      } catch {}
      onLoadFailedRef.current?.({
        errorCode: -9001,
        description: t('tabs.renderProcessReason', { reason: ev.reason || 'crashed' }),
        url,
        kind: 'crash',
      });
    };

    const onFocus = () => {
      const st = useStore.getState();
      if (st.activeId !== tab.id && isShownTab(st, tab.id)) st.setActive(tab.id);
    };
    const onEnterFs = () => onHtmlFullscreenRef.current?.(true);
    const onLeaveFs = () => onHtmlFullscreenRef.current?.(false);

    const onWheel = (ev: WheelEvent) => {
      if (!active || !ev.ctrlKey) return;
      ev.preventDefault();
      let url: string;
      try {
        url = el.getURL();
      } catch {
        return;
      }
      onZoomWheelRef.current?.(ev.deltaY, url);
    };

    const onFavicon = atMost<unknown>(SHOW_EVERY_MS, (raw) => {
      if (tab.mode === 'tor') {
        // Only accept data: from the page itself (loaded via Tor). Never clearnet CDN.
        const favs = (raw as { favicons?: string[] }).favicons;
        const src = favs?.find(
          (f) => typeof f === 'string' && f.startsWith('data:') && f.length < ICON_MAX,
        );
        const next = src || letterFavicon(pageUrl() || 'tor');
        const cur = useStore.getState().tabs.find((t) => t.id === tab.id);
        if (cur?.favicon !== next) updateTab(tab.id, { favicon: next });
        return;
      }
      const favs = (raw as { favicons?: string[] }).favicons;
      const src = favs?.find((f) => typeof f === 'string' && f.length > 0 && f.length < ICON_MAX);
      if (!src) return;
      try {
        const from = pageUrl();
        const cur = useStore.getState().tabs.find((t) => t.id === tab.id);
        if (src.startsWith('data:')) {
          if (cur?.favicon !== src) updateTab(tab.id, { favicon: src });
          void window.shell?.faviconCachePut?.(from, src);
          return;
        }
        if (tab.mode !== 'private' && cur?.favicon !== src) updateTab(tab.id, { favicon: src });
        void window.shell?.faviconCachePut?.(from, src).then((local) => {
          if (typeof local === 'string' && local.startsWith('data:')) {
            const latest = useStore.getState().tabs.find((t) => t.id === tab.id);
            if (latest?.favicon !== local) updateTab(tab.id, { favicon: local });
          } else if (tab.mode === 'private') {
            updateTab(tab.id, { favicon: letterFavicon(from) });
          }
        });
      } catch {}
    });

    const onIpc = (raw: unknown) => {
      const e = raw as { channel?: string; args?: unknown[] };
      if (e.channel === 'djxxr-media') {
        const msg = e.args?.[0] as { hasVideo?: boolean; playing?: boolean } | undefined;
        onMediaStateRef.current?.({
          hasVideo: Boolean(msg?.hasVideo),
          playing: Boolean(msg?.playing),
        });
        return;
      }
      if (e.channel === 'djxxr-mouse-nav') {
        const msg = e.args?.[0] as { dir?: string; source?: string } | undefined;
        if (msg?.dir === 'back' || msg?.dir === 'forward') {
          onBrowserNavRef.current?.(msg.dir, msg.source || 'guest-mouseup');
        }
        return;
      }
      if (e.channel === 'djxxr-link-preview') {
        const msg = e.args?.[0] as
          { type?: string; url?: string; x?: number; y?: number } | undefined;
        if (!msg?.type) return;
        if (msg.type === 'show' && typeof msg.url === 'string') {
          const r = el.getBoundingClientRect();
          onLinkPreviewRef.current?.({
            type: 'show',
            url: msg.url,
            x: r.left + (typeof msg.x === 'number' ? msg.x : 0),
            y: r.top + (typeof msg.y === 'number' ? msg.y : 0),
          });
          return;
        }
        if (msg.type === 'hide' || msg.type === 'leave') {
          onLinkPreviewRef.current?.({ type: msg.type });
        }
        return;
      }
      if (e.channel === 'djxxr-sidebar-edge') {
        const msg = e.args?.[0] as { type?: string } | undefined;
        if (msg?.type === 'enter' || msg?.type === 'leave') {
          window.dispatchEvent(
            new CustomEvent('djxxr-sidebar-edge', { detail: { type: msg.type } }),
          );
        }
        return;
      }
      if (e.channel === 'djxxr-pw') {
        onAutofillMessage(tab, el, e.args?.[0] as AutofillMessage, (offer) =>
          onSaveOfferRef.current(offer),
        );
      }
    };

    el.addEventListener('focus', onFocus);
    el.addEventListener('did-navigate', onCommitted);
    el.addEventListener('did-navigate', onNavigateZoom);
    el.addEventListener('did-navigate-in-page', onInPage);
    el.addEventListener('did-frame-navigate', onFrame);
    el.addEventListener('page-title-updated', onTitle);
    el.addEventListener('did-start-navigation', onStartNavigation);
    el.addEventListener('dom-ready', onReady);
    el.addEventListener('did-finish-load', onFinish);
    el.addEventListener('found-in-page', onFound);
    el.addEventListener('did-fail-load', onFailLoad);
    el.addEventListener('crashed', onCrashed);
    el.addEventListener('render-process-gone', onRenderGone as EventListener);
    el.addEventListener('enter-html-full-screen', onEnterFs);
    el.addEventListener('leave-html-full-screen', onLeaveFs);
    el.addEventListener('wheel', onWheel as EventListener, { passive: false });
    el.addEventListener('page-favicon-updated', onFavicon);
    // A film stops for a moment on every jump along its bar, which is no news for the rest of Vio.
    let pauseTimer: number | undefined;
    const onMediaStart = () => {
      window.clearTimeout(pauseTimer);
      noteTabMedia(tab.id, true);
    };
    const onMediaPause = () => {
      window.clearTimeout(pauseTimer);
      pauseTimer = window.setTimeout(() => noteTabMedia(tab.id, false), 700);
    };
    el.addEventListener('media-started-playing', onMediaStart);
    el.addEventListener('media-paused', onMediaPause);
    const onLoadStop = () => {
      if (!pageLoadingRef.current) return;
      pageLoadingRef.current = false;
      noteTabLoading(tab.id, false);
      page.url = '';
      sync(frameMoved);
      frameMoved = false;
    };
    el.addEventListener('did-stop-loading', onLoadStop);
    el.addEventListener('ipc-message', onIpc);

    // Webview often finishes first navigation before React attaches listeners
    try {
      const cur = el.getURL?.() || '';
      if (cur && tab.mode !== 'tor' && /^https?:/i.test(cur)) {
        recordVisitFromTab(tab, cur, el.getTitle?.() || '');
      }
    } catch {}

    return () => {
      el.removeEventListener('focus', onFocus);
      el.removeEventListener('did-navigate', onCommitted);
      el.removeEventListener('did-navigate', onNavigateZoom);
      el.removeEventListener('did-navigate-in-page', onInPage);
      el.removeEventListener('did-frame-navigate', onFrame);
      showTitle.stop();
      onFavicon.stop();
      askFrames.stop();
      el.removeEventListener('page-title-updated', onTitle);
      el.removeEventListener('did-start-navigation', onStartNavigation);
      el.removeEventListener('dom-ready', onReady);
      el.removeEventListener('did-finish-load', onFinish);
      el.removeEventListener('found-in-page', onFound);
      el.removeEventListener('did-fail-load', onFailLoad);
      el.removeEventListener('crashed', onCrashed);
      el.removeEventListener('render-process-gone', onRenderGone as EventListener);
      el.removeEventListener('enter-html-full-screen', onEnterFs);
      el.removeEventListener('leave-html-full-screen', onLeaveFs);
      el.removeEventListener('wheel', onWheel as EventListener);
      el.removeEventListener('page-favicon-updated', onFavicon);
      el.removeEventListener('media-started-playing', onMediaStart);
      el.removeEventListener('media-paused', onMediaPause);
      window.clearTimeout(pauseTimer);
      el.removeEventListener('did-stop-loading', onLoadStop);
      el.removeEventListener('ipc-message', onIpc);
    };
  }, [
    tab.id,
    tab.mode,
    // Intentionally omit tab.url, sync updates url and must not re-bind listeners (that caused Maximum
    // update depth with live webviews).
    active,
    alive,
    updateTab,
    zoomFactors,
    applyPageScrollbars,
  ]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    void applyPageScrollbars(el);
  }, [applyPageScrollbars]);

  const pwSettings = useStore((s) =>
    [
      s.settings.passwordsEnabled,
      s.settings.passwordsAutofill,
      s.settings.passwordsOfferSave,
    ].join(),
  );
  useEffect(() => {
    if (ref.current) sendAutofillConfig({ id: tab.id, mode: tab.mode }, ref.current);
    return () => closeAutofillMenu(tab.id);
  }, [pwSettings, tab.id, tab.mode, alive]);

  useEffect(() => {
    if (active) focusPage(tab.id, true);
  }, [active, tab.id]);

  // The keyboard goes along with the address bar. If it stayed on the other side, a click there would
  // bring no focus event, and the bar would keep showing this page.
  useEffect(() => {
    const el = ref.current;
    const now = document.activeElement;
    if (active && side && el && now !== el && now?.tagName === 'WEBVIEW') el.focus();
  }, [active, side]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    try {
      const page = pageRef.current;
      page.url ||= el.getURL();
      page.title ||= shortTitle(el.getTitle());
      const { back, forward } = navOf(tab.id, el);
      onNavRef.current(back, forward, page.url, page.title || t('tabs.untitled'));
    } catch {}
  }, [active]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      const wv = el as unknown as { setAudioMuted?: (m: boolean) => void };
      wv.setAudioMuted?.(Boolean(tab.muted));
    } catch {}
  }, [tab.id, tab.muted, alive]);

  // An extension that drives a page in the background needs it painted: hidden pages give no pictures.
  const driven = useStore((s) => {
    try {
      return Boolean(ref.current && s.drivenPages[ref.current.getWebContentsId?.() ?? -1]);
    } catch {
      return false;
    }
  });

  if (
    tab.url === HOME_URL ||
    tab.url === TOR_HOME_URL ||
    tab.url === ABOUT_URL ||
    tab.url.startsWith('about:') ||
    tab.url.startsWith('djxxr://')
  )
    return null;
  if (!alive) return null;

  const partition = tabPartition(tab);
  if (!partition) return null;

  return (
    <webview
      ref={bindWebviewRef as unknown as React.Ref<HTMLElement>}
      className={
        side
          ? `split-${side} ${active ? 'is-on' : ''}`
          : active
            ? ''
            : driven
              ? 'is-driven'
              : 'hidden'
      }
      data-tab-id={tab.id}
      partition={partition}
      allowpopups={'true' as unknown as boolean}
      webpreferences={pagePreferences()}
    />
  );
}

export const TabWebview = memo(TabWebviewInner, (prev, next) => {
  const a = prev.tab;
  const b = next.tab;
  return (
    prev.active === next.active &&
    prev.side === next.side &&
    prev.alive === next.alive &&
    prev.darkPageScrollbars === next.darkPageScrollbars &&
    prev.youtubeGlow === next.youtubeGlow &&
    prev.appTheme === next.appTheme &&
    prev.zoomFactors === next.zoomFactors &&
    a.id === b.id &&
    a.url === b.url &&
    a.title === b.title &&
    a.favicon === b.favicon &&
    a.mode === b.mode &&
    a.second === b.second &&
    a.partition === b.partition &&
    a.muted === b.muted &&
    a.discarded === b.discarded &&
    JSON.stringify(a.loadError ?? null) === JSON.stringify(b.loadError ?? null)
  );
});
