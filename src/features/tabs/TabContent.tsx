import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HomeSearch } from '../../components/HomeSearch';
import { ErrorPage } from '../../components/ErrorPage';
import { PageNav } from '../../components/pages/PageNav';
import { LIBRARY, pageForTab, type PageId } from '../../components/pages/nav';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import type { TorStatusInfo } from '../../components/TorLanding';
import {
  ABOUT_URL,
  HOME_URL,
  shownSplit,
  TOR_HOME_URL,
  useStore,
  type SplitSide,
  type Tab,
} from '../../store';
import { useT } from '../../i18n';
import { useLinkPreview } from '../../hooks/useLinkPreview';
import { DURATION, EASE_OUT, isMotionOff } from '../../lib/motionPresets';
import { SplitDivider } from './SplitDivider';
import { LinkPreviewPopover } from './LinkPreviewPopover';
import { TabWebview, type WebviewEl } from './TabWebview';
import { AutofillMenu } from '../passwords';
import type { SaveOffer } from '../../lib/saveOffer';

const AboutPage = lazy(() =>
  import('../../components/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const HistoryPage = lazy(() =>
  import('../../components/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const BookmarksPage = lazy(() =>
  import('../../components/BookmarksPage').then((m) => ({ default: m.BookmarksPage })),
);
const ExtensionsPage = lazy(() =>
  import('../../components/ExtensionsPage').then((m) => ({ default: m.ExtensionsPage })),
);
const SettingsPage = lazy(() =>
  import('../../components/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const DownloadsPage = lazy(() =>
  import('../../components/DownloadsUI').then((m) => ({ default: m.DownloadsPage })),
);
const TorLanding = lazy(() =>
  import('../../components/TorLanding').then((m) => ({ default: m.TorLanding })),
);

function LazyFallback({ label }: { label?: string }) {
  const t = useT();
  return (
    <div className="lazy-route-fallback" role="status" aria-live="polite">
      {label || t('common.loading')}
    </div>
  );
}

const byId = (a: Tab, b: Tab) => (a.id < b.id ? -1 : 1);

export type TabContentProps = {
  active: Tab | undefined;
  activeId: string;
  tabs: Tab[];
  activeIsTor: boolean;
  isHistoryPage: boolean;
  isDownloadsPage: boolean;
  isBookmarksPage: boolean;
  isExtensionsPage: boolean;
  isSettingsPage: boolean;
  isAboutPage: boolean;
  isInternalAbout: boolean;
  isHome: boolean;
  isTorHome: boolean;
  windowMode: 'normal' | 'private' | 'tor';
  torInfo: TorStatusInfo | null;
  setTorInfo: Dispatch<SetStateAction<TorStatusInfo | null>>;
  torBusy: boolean;
  torError: string | null;
  torProgress: string | null;
  navigateActive: (url: string, query?: string, opts?: { typed?: boolean }) => void;
  openBookmarkUrl: (url: string, opts?: { newTab?: boolean }) => void;
  openBookmarkDialog: (
    url?: string,
    title?: string,
    id?: string,
    at?: { x: number; y: number },
  ) => void;
  currentView: () => WebviewEl | null;
  bumpZoom: (delta: number, pageUrl?: string) => void;
  doBrowserNav: (dir: 'back' | 'forward', source?: string) => void;
  onNav: (canBack: boolean, canForward: boolean, url: string, title?: string) => void;
  setSaveOffer: Dispatch<SetStateAction<SaveOffer | null>>;
  onGuestMeta: (tabId: string, webContentsId: number | null) => void;
  tabMediaRef: MutableRefObject<Record<string, { hasVideo: boolean; playing: boolean }>>;
  setPageHasVideo: Dispatch<SetStateAction<boolean>>;
  setFindActive: Dispatch<SetStateAction<number>>;
  setFindTotal: Dispatch<SetStateAction<number>>;
  htmlFullscreen: boolean;
  setHtmlFullscreen: Dispatch<SetStateAction<boolean>>;
};

export function TabContent({
  active,
  activeId,
  tabs,
  activeIsTor,
  isHistoryPage,
  isDownloadsPage,
  isBookmarksPage,
  isExtensionsPage,
  isSettingsPage,
  isAboutPage,
  isInternalAbout,
  isHome,
  isTorHome,
  windowMode,
  torInfo,
  setTorInfo,
  torBusy,
  torError,
  torProgress,
  navigateActive,
  openBookmarkUrl,
  openBookmarkDialog,
  currentView,
  bumpZoom,
  doBrowserNav,
  onNav,
  setSaveOffer,
  onGuestMeta,
  tabMediaRef,
  setPageHasVideo,
  setFindActive,
  setFindTotal,
  htmlFullscreen,
  setHtmlFullscreen,
}: TabContentProps) {
  const tr = useT();
  const settings = useStore((s) => s.settings);
  const newTab = useStore((s) => s.newTab);
  const updateTab = useStore((s) => s.updateTab);
  const setActive = useStore((s) => s.setActive);
  const pair = useStore(shownSplit);
  // A page in full screen covers the other one too.
  const split = htmlFullscreen ? null : pair;
  const sideOf = (id: string): SplitSide | undefined =>
    split?.left === id ? 'left' : split?.right === id ? 'right' : undefined;
  const pushHistory = useStore((s) => s.pushHistory);
  const patchSettings = useStore((s) => s.patchSettings);
  const motionOff = isMotionOff(settings);
  const linkPreviewOk =
    settings.linkPreviewEnabled !== false &&
    windowMode === 'normal' &&
    !activeIsTor &&
    active?.mode !== 'private' &&
    active?.mode !== 'tor';
  const linkPreview = useLinkPreview(Boolean(linkPreviewOk));
  const [adblockReady, setAdblockReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const mark = () => {
      if (!cancelled) setAdblockReady(true);
    };
    // A page opened before an extension has loaded stays without it until it is reloaded.
    const afterExtensions = () =>
      void Promise.resolve(window.shell?.extensionsLoaded?.()).then(mark, mark);
    void window.shell?.adblockStatus?.().then((st) => {
      if (st && (st as { ready?: boolean }).ready) afterExtensions();
    });
    const off = window.shell?.onServicesReady?.(afterExtensions);
    const t = window.setTimeout(mark, 2000);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      off?.();
    };
  }, []);
  // Opacity only, y/scale made about:* ↔ webview (and about↔about) feel like a jump.
  const aboutMotion = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: {
      opacity: 0,
      transition: { duration: motionOff ? DURATION.reduced : DURATION.fast, ease: EASE_OUT },
    },
    transition: { duration: motionOff ? DURATION.reduced : DURATION.fast, ease: EASE_OUT },
  };
  const settingsTab = useStore((s) => s.settingsTab);
  const pageId: PageId | null = isSettingsPage
    ? pageForTab(settingsTab).page
    : isAboutPage
      ? 'about'
      : (LIBRARY.find((x) => x.url === active?.url)?.id ?? null);

  return (
    <>
      <AnimatePresence initial={false}>
        {isInternalAbout && active && (
          <motion.div
            key="pages"
            className="about-view-fade pg"
            initial={aboutMotion.initial}
            animate={aboutMotion.animate}
            exit={aboutMotion.exit}
            transition={aboutMotion.transition}
          >
            {/* The side list stays put; only the page next to it changes. */}
            <PageNav active={pageId} />
            <motion.div
              key={active.url}
              className="pg-view"
              initial={aboutMotion.initial}
              animate={aboutMotion.animate}
              transition={aboutMotion.transition}
            >
              {isHistoryPage && (
                <ErrorBoundary name="about:history">
                  <Suspense fallback={<LazyFallback />}>
                    <HistoryPage
                      onOpen={(url) => {
                        navigateActive(url);
                      }}
                      onOpenNewTab={(url) => newTab(url)}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}
              {isDownloadsPage && (
                <ErrorBoundary name="about:downloads">
                  <Suspense fallback={<LazyFallback />}>
                    <DownloadsPage />
                  </Suspense>
                </ErrorBoundary>
              )}
              {isBookmarksPage && (
                <ErrorBoundary name="about:bookmarks">
                  <Suspense fallback={<LazyFallback />}>
                    <BookmarksPage
                      onOpen={openBookmarkUrl}
                      onEditBookmark={(b) => openBookmarkDialog(b.url, b.title, b.id)}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}
              {isExtensionsPage && (
                <ErrorBoundary name="about:extensions">
                  <Suspense fallback={<LazyFallback />}>
                    <ExtensionsPage />
                  </Suspense>
                </ErrorBoundary>
              )}
              {isAboutPage && (
                <ErrorBoundary name="about:about">
                  <Suspense fallback={<LazyFallback />}>
                    <AboutPage />
                  </Suspense>
                </ErrorBoundary>
              )}
              {isSettingsPage && (
                <ErrorBoundary name="about:settings">
                  <Suspense fallback={<LazyFallback />}>
                    <SettingsPage />
                  </Suspense>
                </ErrorBoundary>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* While Tor is connecting its window has no tab yet. */}
      {(isTorHome || (windowMode === 'tor' && !active)) && (
        <Suspense fallback={<LazyFallback />}>
          <TorLanding
            info={torInfo}
            busy={torBusy}
            error={torError}
            progress={torProgress}
            showDisclaimer={!settings.torSeenDisclaimer}
            onDismissDisclaimer={() => patchSettings({ torSeenDisclaimer: true })}
            onRefresh={() => {
              void window.shell?.torRefresh?.().then((st) => setTorInfo(st || null));
            }}
            onRetry={() => window.dispatchEvent(new Event('djxxr-open-tor'))}
            onStartBrowse={(url) => navigateActive(url)}
          />
        </Suspense>
      )}
      {isHome && active && !activeIsTor && !isHistoryPage && (
        <>
          {windowMode === 'private' && <p className="private-note">{tr('chrome.privateBanner')}</p>}
          <HomeSearch
            onGo={(url, query) => {
              if (windowMode === 'private') {
                useStore.getState().newPrivateTab(url);
                return;
              }
              if (windowMode === 'tor') {
                const part = useStore.getState().tabs.find((t) => t.mode === 'tor')?.partition;
                if (part) useStore.getState().newTorTab({ url, partition: part });
                return;
              }
              if (settings.openSearchInNewTab && query) {
                pushHistory(query);
                newTab(url);
                return;
              }
              navigateActive(url, query);
            }}
          />
        </>
      )}
      {tabs
        .filter((t) => t.loadError && (t.id === activeId || sideOf(t.id)))
        .filter((t) => !/^(?:about|djxxr):/i.test(t.url))
        .map((t) => {
          const err = t.loadError!;
          const side = sideOf(t.id);
          return (
            <div
              key={`error-${t.id}`}
              className={`page-error-pane ${side ? `split-${side} ${t.id === activeId ? 'is-on' : ''}` : ''}`}
              onPointerDown={() => {
                if (t.id !== activeId) setActive(t.id);
              }}
            >
              <ErrorPage
                url={err.url}
                errorCode={err.errorCode}
                description={err.description}
                kind={err.kind === 'crash' ? 'crash' : 'network'}
                onRetry={() => {
                  updateTab(t.id, { loadError: null });
                  const el = document.querySelector(`webview[data-tab-id="${CSS.escape(t.id)}"]`);
                  try {
                    (el as unknown as WebviewEl | null)?.reload();
                  } catch {
                    if (err.url && t.id === activeId) navigateActive(err.url);
                  }
                }}
              />
            </div>
          );
        })}
      {/* In an order that never changes: a <webview> moved in the document starts its page anew. */}
      {[...tabs].sort(byId).map((t) => {
        const isActive =
          t.id === activeId &&
          t.url !== HOME_URL &&
          t.url !== TOR_HOME_URL &&
          !t.url.startsWith('about:') &&
          !t.url.startsWith('djxxr://') &&
          t.url !== ABOUT_URL;
        const keep =
          adblockReady &&
          t.url !== HOME_URL &&
          t.url !== TOR_HOME_URL &&
          !t.url.startsWith('about:') &&
          !t.url.startsWith('djxxr://') &&
          t.url !== ABOUT_URL &&
          (t.id === activeId || Boolean(sideOf(t.id)) || !t.discarded);
        return (
          <TabWebview
            key={t.id}
            tab={t}
            active={isActive}
            side={sideOf(t.id)}
            alive={keep}
            zoomFactors={settings.zoomFactors}
            onZoomWheel={(deltaY, url) => bumpZoom(deltaY > 0 ? -0.1 : 0.1, url)}
            onFoundInPage={(result) => {
              setFindActive(result.activeMatchOrdinal ?? 0);
              setFindTotal(result.matches ?? 0);
            }}
            onLoadFailed={(payload) => {
              updateTab(t.id, { loadError: payload });
            }}
            onHtmlFullscreen={(on) => {
              if (t.id === activeId) setHtmlFullscreen(on);
            }}
            onMediaState={(st) => {
              tabMediaRef.current[t.id] = st;
              if (t.id === activeId) {
                const next = st.hasVideo;
                setPageHasVideo((prev) => (prev === next ? prev : next));
              }
            }}
            onBrowserNav={(dir, source) => doBrowserNav(dir, source)}
            onNav={(b, f, u, title) => onNav(b, f, u, title)}
            onSaveOffer={setSaveOffer}
            onGuestMeta={onGuestMeta}
            onLinkPreview={(msg) => {
              if (!linkPreviewOk || t.id !== activeId) return;
              if (msg.type === 'show') {
                const partition =
                  t.mode === 'tor' && t.partition
                    ? t.partition
                    : t.mode === 'private'
                      ? t.partition || ''
                      : t.second
                        ? 'persist:second'
                        : 'persist:main';
                if (!partition || t.mode === 'tor' || t.mode === 'private') return;
                linkPreview.show({
                  url: msg.url,
                  x: msg.x,
                  y: msg.y,
                  partition,
                });
                return;
              }
              if (msg.type === 'hide') linkPreview.close();
              else linkPreview.scheduleClose();
            }}
            darkPageScrollbars={settings.darkPageScrollbars}
            youtubeGlow={!!settings.youtubeGlow}
            appTheme={settings.theme}
          />
        );
      })}
      {split && <SplitDivider split={split} />}
      <AutofillMenu activeId={activeId} />
      <LinkPreviewPopover
        target={linkPreview.target}
        onClose={linkPreview.close}
        onHoldChange={linkPreview.onHoldChange}
        onOpenTab={(url) => newTab(url)}
      />
    </>
  );
}
