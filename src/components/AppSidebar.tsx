import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as RE,
} from 'react';
import { createPortal } from 'react-dom';
import { LayoutGroup, motion } from 'motion/react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ExternalLink,
  Home,
  PanelLeftClose,
  Pin,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { useT } from '../i18n';
import { MediaMiniPlayer } from '../features/media';
import { badgeText, unreadIn } from '../lib/unread';
import { getWindowMode, getWindowPartition } from '../lib/windowBoot';
import { HOME_URL, TOR_HOME_URL, isBookmarkableUrl, useStore, type SideApp } from '../store';
import { EXT_PANEL, extPanelKey, panelForPage, type ExtPanel } from '../store/uiSlice';
import { SideAppIcon } from './SideAppIcon';

const PANEL_W_MIN = 280;
const PANEL_W_MAX = 720;

function clampPanelWidth(n: number) {
  return Math.round(Math.min(PANEL_W_MAX, Math.max(PANEL_W_MIN, n)));
}

type WebviewEl = HTMLElement & {
  src: string;
  reload: () => void;
  insertCSS: (css: string) => Promise<string>;
  setAudioMuted?: (muted: boolean) => void;
  addEventListener: (type: string, listener: (...args: unknown[]) => void) => void;
  removeEventListener: (type: string, listener: (...args: unknown[]) => void) => void;
};

function wantsCompactSideUa(app: SideApp) {
  const key = `${app.id} ${app.url}`.toLowerCase();
  return /gmail|mail\.google\.com/.test(key);
}

function SideWebview({
  app,
  active,
  webRef,
  loadingLabel,
  onBadge,
}: {
  app: SideApp;
  active: boolean;
  webRef: (el: WebviewEl | null) => void;
  loadingLabel: string;
  onBadge: (id: string, count: number) => void;
}) {
  const local = useRef<WebviewEl | null>(null);
  // In a private window an app has a sign-in of its own, gone with the window.
  const partition = getWindowMode() === 'private' ? getWindowPartition() : 'persist:main';
  const [loaded, setLoaded] = useState(false);
  const compact = wantsCompactSideUa(app);

  useEffect(() => {
    const el = local.current;
    if (!el) return;
    const onStop = () => setLoaded(true);
    const onReady = () => {
      setLoaded(true);
      try {
        el.setAudioMuted?.(Boolean(app.muted));
      } catch {}
      if (!compact) return;
      void el
        .insertCSS('html,body{min-width:0!important;} body{-webkit-text-size-adjust:100%;}')
        .catch(() => {});
    };
    // Messenger shows "(1) Messenger" and "Anna sent…" by turns: a title without a number counts only
    // when it stays.
    let read: ReturnType<typeof setTimeout> | undefined;
    const onTitle = (raw: unknown) => {
      const count = unreadIn((raw as { title?: string })?.title || '');
      clearTimeout(read);
      if (count) onBadge(app.id, count);
      else read = setTimeout(() => onBadge(app.id, 0), 3000);
    };
    el.addEventListener('did-stop-loading', onStop);
    el.addEventListener('dom-ready', onReady);
    el.addEventListener('page-title-updated', onTitle);
    return () => {
      clearTimeout(read);
      el.removeEventListener('did-stop-loading', onStop);
      el.removeEventListener('dom-ready', onReady);
      el.removeEventListener('page-title-updated', onTitle);
    };
  }, [app.id, app.muted, compact, onBadge]);

  useEffect(() => {
    const el = local.current;
    if (!el) return;
    try {
      el.setAudioMuted?.(Boolean(app.muted));
    } catch {}
  }, [app.id, app.muted]);

  if (!partition) return null;
  return (
    <div className={`side-webview-wrap ${active ? 'on' : ''}`}>
      {!loaded && active && <div className="side-webview-loading">{loadingLabel}</div>}
      <webview
        ref={(node) => {
          local.current = node as unknown as WebviewEl | null;
          webRef(local.current);
        }}
        className="side-webview"
        src={app.url}
        partition={partition}
        {...(compact ? { useragent: 'VioSideCompact' } : {})}
        allowpopups={'true' as unknown as boolean}
      />
    </div>
  );
}

function SortableAppBtn({
  app,
  on,
  badge,
  motionOff,
  disabled,
  onOpen,
  onContext,
}: {
  app: SideApp;
  on: boolean;
  badge: number;
  motionOff: boolean;
  disabled: boolean;
  onOpen: () => void;
  onContext: (e: ReactMouseEvent) => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`side-rail-btn side-rail-app ${on ? 'on' : ''} ${isDragging ? 'dragging' : ''}`}
      style={style}
      title={badge ? t('sidebar.withCount', { label: app.label, count: badge }) : app.label}
      disabled={disabled}
      onClick={onOpen}
      onContextMenu={onContext}
      {...attributes}
      {...listeners}
    >
      {on && !motionOff && (
        <motion.span
          className="side-rail-indicator"
          layoutId="side-rail-active"
          transition={{ type: 'spring', stiffness: 480, damping: 36 }}
        />
      )}
      {on && motionOff && <span className="side-rail-indicator" />}
      <span className="side-rail-ico">
        <SideAppIcon app={app} />
      </span>
      {badge > 0 && (
        <span className="side-rail-badge" aria-hidden>
          {badgeText(badge)}
        </span>
      )}
    </button>
  );
}

type CtxMenu = { appId: string; anchor: DOMRect } | null;

function placeSideAppCtx(anchor: DOMRect, menuW: number, menuH: number) {
  const PAD = 8;
  const GAP = 6;
  let left = anchor.right + GAP;
  let top = anchor.top;
  if (left + menuW > window.innerWidth - PAD) {
    left = Math.max(PAD, anchor.left - menuW - GAP);
  }
  if (top + menuH > window.innerHeight - PAD) {
    top = Math.max(PAD, window.innerHeight - menuH - PAD);
  }
  if (top < PAD) top = PAD;
  if (left < PAD) left = PAD;
  return { left, top };
}

// A <webview> moved in the document starts anew, so their order never changes.
const byPanelKey = (a: ExtPanel, b: ExtPanel) => (extPanelKey(a) < extPanelKey(b) ? -1 : 1);

function ExtPanelView({
  url,
  viewRef,
  onClose,
}: {
  url: string;
  viewRef: (el: WebviewEl | null) => void;
  /** The page of the panel closed itself. */
  onClose: () => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = ref.current;
    const gone = () => closeRef.current();
    el?.addEventListener('close', gone);
    return () => el?.removeEventListener('close', gone);
  }, []);
  return (
    <webview
      ref={(node) => {
        ref.current = node as unknown as HTMLElement | null;
        viewRef(node as unknown as WebviewEl | null);
      }}
      className="side-webview ext"
      src={url}
      partition="persist:main"
    />
  );
}

export function AppSidebar({
  torWindow,
  torTab,
  onHome,
  onOpenTab,
  onSideAppMenuOpenChange,
}: {
  /** Nothing of the ordinary session is even loaded here. */
  torWindow: boolean;
  /** A Tor tab is in front: the panel stays closed, what was open before keeps running. */
  torTab: boolean;
  onHome: () => void;
  onOpenTab: (url: string) => void;
  /** Keep auto-sidebar open while the app context menu is visible. */
  onSideAppMenuOpenChange?: (open: boolean) => void;
}) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const sideApps = useStore((s) => s.sideApps);
  const tabs = useStore((s) => s.tabs);
  const activeId = useStore((s) => s.activeId);
  const openSideApp = useStore((s) => s.openSideApp);
  const closeSidePanel = useStore((s) => s.closeSidePanel);
  const addSideApp = useStore((s) => s.addSideApp);
  const removeSideApp = useStore((s) => s.removeSideApp);
  const reorderSideApps = useStore((s) => s.reorderSideApps);
  const setSideAppMuted = useStore((s) => s.setSideAppMuted);
  const setSideAppBackground = useStore((s) => s.setSideAppBackground);
  const patchSettings = useStore((s) => s.patchSettings);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const views = useRef<Record<string, WebviewEl | null>>({});
  const [mounted, setMounted] = useState<Record<string, boolean>>({});
  const [badges, setBadges] = useState<Record<string, number>>({});
  const [ctx, setCtx] = useState<CtxMenu>(null);
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number } | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);
  const resizeRef = useRef<{ startX: number; startW: number } | null>(null);

  const extPanels = useStore((s) => s.extPanels);
  const frontPageId = useStore((s) => s.frontPageId);
  const closeExtPanels = useStore((s) => s.closeExtPanels);
  const active = sideApps.find((a) => a.id === settings.activeSideAppId) ?? null;
  const shownExt =
    settings.activeSideAppId === EXT_PANEL ? panelForPage(extPanels, frontPageId) : null;
  const panelOpen = !torWindow && !torTab && settings.sidePanelOpen && !!(active || shownExt);
  const motionOff =
    settings.perfReduceMotion ||
    !settings.uiMotion ||
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const onBadge = useCallback((id: string, count: number) => {
    setBadges((prev) => (prev[id] === count ? prev : { ...prev, [id]: count }));
  }, []);

  useEffect(() => {
    if (panelOpen && active) {
      setMounted((m) => (m[active.id] ? m : { ...m, [active.id]: true }));
    }
  }, [panelOpen, active]);

  // Apps counted in the background are loaded when Vio has settled, in the main window only.
  const counted = sideApps
    .filter((a) => a.background)
    .map((a) => a.id)
    .join(' ');
  useEffect(() => {
    if (!counted || getWindowMode() !== 'normal') return;
    let gone = false;
    const timer = setTimeout(() => {
      void window.shell?.getWindowBoot?.().then((boot) => {
        if (gone || boot?.secondary || boot?.mode !== 'normal') return;
        setMounted((m) => ({
          ...m,
          ...Object.fromEntries(counted.split(' ').map((id) => [id, true])),
        }));
      });
    }, 8000);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [counted]);

  useEffect(() => {
    onSideAppMenuOpenChange?.(!!ctx);
    return () => onSideAppMenuOpenChange?.(false);
  }, [ctx, onSideAppMenuOpenChange]);

  useLayoutEffect(() => {
    if (!ctx) {
      setCtxPos(null);
      return;
    }
    const el = ctxMenuRef.current;
    const w = el?.offsetWidth || 168;
    const h = el?.offsetHeight || 140;
    setCtxPos(placeSideAppCtx(ctx.anchor, w, h));
  }, [ctx]);

  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, [ctx]);

  const applyPanelWidth = useCallback((w: number) => {
    const next = clampPanelWidth(w);
    const app = document.querySelector('.app') as HTMLElement | null;
    if (app) {
      app.style.setProperty('--panel-w', `${next}px`);
      if (app.classList.contains('side-panel-open') && app.classList.contains('sidebar-docked')) {
        app.style.setProperty('--side-total', `${52 + next}px`);
      }
    }
    return next;
  }, []);

  const onResizePointerDown = (e: RE<HTMLDivElement>) => {
    if (!panelOpen) return;
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { startX: e.clientX, startW: settings.sidePanelWidth };
    document.documentElement.classList.add('side-panel-resizing');
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onResizePointerMove = (e: RE<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    applyPanelWidth(drag.startW + (e.clientX - drag.startX));
  };

  const onResizePointerUp = (e: RE<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    resizeRef.current = null;
    document.documentElement.classList.remove('side-panel-resizing');
    const next = applyPanelWidth(drag.startW + (e.clientX - drag.startX));
    patchSettings({ sidePanelWidth: next });
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const onDragEnd = (ev: DragEndEvent) => {
    const { active: a, over } = ev;
    if (!over || a.id === over.id) return;
    const ids = sideApps.map((x) => x.id);
    const oldIndex = ids.indexOf(String(a.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    reorderSideApps(arrayMove(ids, oldIndex, newIndex));
  };

  const activeTab = tabs.find((x) => x.id === activeId) ?? tabs[0];
  const pinUrl = activeTab?.url || '';
  // The list is saved, and a private window leaves nothing behind.
  const canPin = Boolean(
    !torTab && getWindowMode() === 'normal' && pinUrl && isBookmarkableUrl(pinUrl),
  );

  const pinActivePage = (e?: { preventDefault?: () => void; stopPropagation?: () => void }) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (!canPin) return;
    if (sideApps.some((a) => a.url === pinUrl)) {
      const existing = sideApps.find((a) => a.url === pinUrl);
      if (existing) openSideApp(existing.id);
      return;
    }
    const label = (activeTab?.title && activeTab.title !== '…' ? activeTab.title : pinUrl).slice(
      0,
      48,
    );
    addSideApp({ label, url: pinUrl });
  };

  const ctxApp = ctx ? sideApps.find((a) => a.id === ctx.appId) : null;
  const docked = settings.sidebarMode === 'on';
  const onHomePage = activeTab?.url === HOME_URL || activeTab?.url === TOR_HOME_URL;

  const focusAddressBar = () => {
    const el = document.getElementById('omnibox-input') as HTMLInputElement | null;
    el?.focus();
    el?.select();
  };

  return (
    <div
      className={`side-shell ${panelOpen ? 'panel-open' : ''} ${settings.uiGlass ? 'glass' : ''}`}
    >
      <aside className="side-rail">
        <LayoutGroup id="side-rail">
          <div className="side-rail-group" role="group" aria-label={t('sidebar.navGroup')}>
            <button
              type="button"
              className={`side-rail-btn ${onHomePage ? 'is-current' : ''}`}
              title={t('sidebar.home')}
              aria-current={onHomePage ? 'page' : undefined}
              onClick={onHome}
            >
              <Home size={18} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="side-rail-btn"
              title={t('sidebar.search')}
              onClick={focusAddressBar}
            >
              <Search size={18} strokeWidth={1.75} />
            </button>
          </div>

          {torWindow ? null : <div className="side-rail-sep" aria-hidden />}

          <div
            className="side-rail-group side-rail-apps"
            role="group"
            aria-label={t('sidebar.appsGroup')}
          >
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={sideApps.map((a) => a.id)}
                strategy={verticalListSortingStrategy}
              >
                {(torWindow ? [] : sideApps).map((app) => {
                  const on = panelOpen && active?.id === app.id;
                  return (
                    <SortableAppBtn
                      key={app.id}
                      app={app}
                      on={on}
                      badge={badges[app.id] || 0}
                      motionOff={motionOff}
                      disabled={torTab}
                      onOpen={() => openSideApp(app.id)}
                      onContext={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const anchor = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        setCtx({ appId: app.id, anchor });
                      }}
                    />
                  );
                })}
              </SortableContext>
            </DndContext>
          </div>

          <div className="side-rail-sep" aria-hidden />

          <div className="side-rail-foot">
            <MediaMiniPlayer motionOff={motionOff} />
            {torWindow ? null : (
              <button
                type="button"
                className="side-rail-btn"
                title={canPin ? t('sidebar.addApp') : t('sidebar.addAppDisabled')}
                disabled={!canPin}
                onClick={pinActivePage}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <Plus size={18} strokeWidth={1.75} />
              </button>
            )}
            <button
              type="button"
              className="side-rail-btn"
              title={docked ? t('sidebar.autoHide') : t('sidebar.pinRail')}
              aria-pressed={docked}
              onClick={() => patchSettings({ sidebarMode: docked ? 'auto' : 'on' })}
            >
              {docked ? (
                <PanelLeftClose size={18} strokeWidth={1.75} />
              ) : (
                <Pin size={18} strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              className="side-rail-btn"
              title={t('sidebar.settings')}
              onClick={() => setSettingsTab('general')}
            >
              <Settings2 size={18} strokeWidth={1.75} />
            </button>
          </div>
        </LayoutGroup>
      </aside>

      <section className={`side-panel ${panelOpen ? 'open' : ''}`} aria-hidden={!panelOpen}>
        {!torWindow && (active || extPanels.length > 0 || Object.keys(mounted).length > 0) && (
          <>
            <header className="side-panel-bar">
              <div className="side-panel-title">
                {active ? (
                  <SideAppIcon app={active} />
                ) : shownExt?.icon ? (
                  <img src={shownExt.icon} alt="" width={18} height={18} />
                ) : (
                  <Puzzle size={18} strokeWidth={1.75} />
                )}
                <strong>{active ? active.label : shownExt?.name}</strong>
              </div>
              <div className="side-panel-actions">
                <button
                  type="button"
                  className="icon-btn sm"
                  title={t('common.refresh')}
                  onClick={() => {
                    try {
                      views.current[
                        active ? active.id : shownExt ? extPanelKey(shownExt) : ''
                      ]?.reload();
                    } catch {}
                  }}
                >
                  <RefreshCw size={14} strokeWidth={1.75} />
                </button>
                {active ? (
                  <button
                    type="button"
                    className="icon-btn sm"
                    title={t('sidebar.openInTab')}
                    onClick={() => onOpenTab(active.url)}
                  >
                    <ExternalLink size={14} strokeWidth={1.75} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="icon-btn sm"
                  title={t('sidebar.closePanel')}
                  onClick={closeSidePanel}
                >
                  <X size={14} />
                </button>
              </div>
            </header>

            <div className="side-panel-stage">
              {[...extPanels].sort(byPanelKey).map((panel) => (
                <div
                  className={`side-webview-wrap${panelOpen && panel === shownExt ? ' on' : ''}`}
                  key={`${extPanelKey(panel)} ${panel.url}`}
                >
                  <ExtPanelView
                    url={panel.url}
                    viewRef={(node) => {
                      views.current[extPanelKey(panel)] = node;
                    }}
                    onClose={() => closeExtPanels((p) => extPanelKey(p) === extPanelKey(panel))}
                  />
                </div>
              ))}
              {sideApps.map((app) =>
                mounted[app.id] ? (
                  <SideWebview
                    key={wantsCompactSideUa(app) ? `${app.id}-compact` : app.id}
                    app={app}
                    active={panelOpen && app.id === active?.id}
                    loadingLabel={t('sidebar.loadingApp', { label: app.label })}
                    onBadge={onBadge}
                    webRef={(el) => {
                      views.current[app.id] = el;
                    }}
                  />
                ) : null,
              )}
            </div>

            <div
              className="side-panel-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('sidebar.resizeAria')}
              title={t('sidebar.resizeTitle')}
              onPointerDown={onResizePointerDown}
              onPointerMove={onResizePointerMove}
              onPointerUp={onResizePointerUp}
              onPointerCancel={onResizePointerUp}
              onDoubleClick={() => {
                const next = applyPanelWidth(420);
                patchSettings({ sidePanelWidth: next });
              }}
            />
          </>
        )}
      </section>

      {ctx &&
        ctxApp &&
        createPortal(
          <div
            className="tab-ctx-backdrop"
            onMouseDown={() => setCtx(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtx(null);
            }}
          >
            <div
              ref={ctxMenuRef}
              className="tab-ctx-menu side-rail-ctx"
              style={ctxPos ? { left: ctxPos.left, top: ctxPos.top } : { left: -9999, top: 0 }}
              role="menu"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  openSideApp(ctxApp.id);
                  setCtx(null);
                }}
              >
                {t('sidebar.ctxOpen')}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onOpenTab(ctxApp.url);
                  setCtx(null);
                }}
              >
                {t('sidebar.openInTab')}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const next = !ctxApp.muted;
                  setSideAppMuted(ctxApp.id, next);
                  try {
                    views.current[ctxApp.id]?.setAudioMuted?.(next);
                  } catch {}
                  setCtx(null);
                }}
              >
                {ctxApp.muted ? t('sidebar.ctxUnmute') : t('sidebar.ctxMute')}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSideAppBackground(ctxApp.id, !ctxApp.background);
                  setCtx(null);
                }}
              >
                {t(ctxApp.background ? 'sidebar.ctxCountOff' : 'sidebar.ctxCountOn')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  removeSideApp(ctxApp.id);
                  setCtx(null);
                }}
              >
                {t('sidebar.ctxUnpin')}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
