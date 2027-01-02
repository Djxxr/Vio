import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Plus, Shield, VenetianMask } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import { useT } from '../../i18n';
import { sleepTabNow } from '../../lib/tabDiscard';
import {
  BOOKMARKS_BAR_FOLDER_ID,
  isPrivateTab,
  isTorTab,
  splitNeighbour,
  useStore,
  type SplitSide,
} from '../../store';
import { fitMenu } from '../../lib/fitMenu';
import { tabTransition, MENU_MOTION } from '../../lib/motionPresets';
import { pruneTabGroups } from '../../store/tabGroupsSlice';
import { TabHoverCard, useTabHoverCard } from './TabHoverCard';
import { TabItem } from './TabItem';
import { TabSwitcher } from './TabSwitcher';
import { TabDragGhost, ghostLook } from './TabDragGhost';
import { dropZoneAt, SplitDropZones, type DropZone } from './SplitDropZones';
import { SystemDragSensor } from './systemDrag';
import { canTearOff, tearOffTab, useTabReceive } from '../../lib/tabTearOff';
import { TabGroupChip, TabGroupEditor, type GroupEditorState } from './TabGroupChip';
import { addBookmarkWithToast } from '../../lib/bookmarkToast';
import { closeManyTabs, closeTabOrWindow } from '../../lib/closeTabOrWindow';
import { openCopied } from '../../lib/openCopied';

export type TabMenuState = { x: number; y: number; tabId: string } | null;
export type NewTabMenuState = { x: number; y: number } | null;

export type TabStripProps = {
  windowMode: 'normal' | 'private' | 'tor';
  hotTabs: Record<string, number>;
  torBusy: boolean;
  openTorTab: (url?: string) => void | Promise<void>;
  tabMenu: TabMenuState;
  newTabMenu: NewTabMenuState;
  setTabMenu: Dispatch<SetStateAction<TabMenuState>>;
  setNewTabMenu: Dispatch<SetStateAction<NewTabMenuState>>;
};

const systemDrag = Boolean(window.shell?.systemTabDrag);

document.documentElement.classList.toggle('system-tab-drag', systemDrag);

type DragPhase = 'idle' | 'dragging' | 'dropped';

export function TabStrip({
  hotTabs,
  torBusy,
  openTorTab,
  tabMenu,
  newTabMenu,
  setTabMenu,
  setNewTabMenu,
  windowMode,
}: TabStripProps) {
  const {
    tabs,
    activeId,
    closedTabs,
    newTab,
    newTabBeside,
    setActive,
    pinTab,
    muteTab,
    reopenClosedTab,
    closeOtherTabs,
    closeTabsToRight,
    duplicateTab,
    settings,
    tabGroups,
    splits,
    openSplit,
    endSplit,
    openOnOtherAccount,
    patchSettings,
  } = useStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeId: s.activeId,
      closedTabs: s.closedTabs,
      newTab: s.newTab,
      newTabBeside: s.newTabBeside,
      setActive: s.setActive,
      pinTab: s.pinTab,
      muteTab: s.muteTab,
      reopenClosedTab: s.reopenClosedTab,
      closeOtherTabs: s.closeOtherTabs,
      closeTabsToRight: s.closeTabsToRight,
      duplicateTab: s.duplicateTab,
      settings: s.settings,
      tabGroups: s.tabGroups,
      splits: s.splits,
      openSplit: s.openSplit,
      endSplit: s.endSplit,
      openOnOtherAccount: s.openOnOtherAccount,
      patchSettings: s.patchSettings,
    })),
  );

  const tr = useT();

  const motionOff =
    settings.perfReduceMotion ||
    !settings.uiMotion ||
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const onSide = settings.tabsPlace === 'side';
  // From the side a tab only fades in: stretching it would move all those below.
  const tabMotion = tabTransition(Boolean(motionOff) || onSide);

  const [dragPhase, setDragPhase] = useState<DragPhase>('idle');
  const [groupEditor, setGroupEditor] = useState<GroupEditorState>(null);
  const [menuView, setMenuView] = useState<'main' | 'groups'>('main');
  const hoverCard = useTabHoverCard(
    Boolean(tabMenu || newTabMenu || groupEditor || dragPhase !== 'idle'),
  );
  const pointerStart = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [detachId, setDetachId] = useState<string | null>(null);
  const detachRef = useRef(false);
  const outsideRef = useRef(false);
  const [zone, setZone] = useState<DropZone | null>(null);
  useTabReceive();
  useEffect(() => {
    // With the next picture: asked now, the window would be measured twice for one change of tab.
    const frame = requestAnimationFrame(() =>
      stripRef.current
        ?.querySelector(`[data-tab-id="${CSS.escape(activeId)}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [activeId, onSide]);
  // No drop target while tearing off, so the neighbours close the gap.
  const collision: CollisionDetection = (args) => (detachRef.current ? [] : closestCenter(args));

  const pointerAt = (delta: { x: number; y: number }) => {
    const s = pointerStart.current;
    return s
      ? { x: s.x + delta.x, y: s.y + delta.y, sx: s.sx + delta.x, sy: s.sy + delta.y }
      : null;
  };
  const overBookmarksBar = (x: number, y: number) =>
    Boolean(document.elementFromPoint(x, y)?.closest('.bookmarks-bar'));

  const onDragMove = (ev: DragMoveEvent) => {
    const p = pointerAt(ev.delta);
    const rect = stripRef.current?.getBoundingClientRect();
    if (!p || !rect) return;
    const outOfWindow = p.x < 0 || p.y < 0 || p.x > window.innerWidth || p.y > window.innerHeight;
    const away = onSide
      ? p.x < rect.left - 40 || p.x > rect.right + 40
      : p.y < rect.top - 40 || p.y > rect.bottom + 40;
    const next =
      (outOfWindow || away) && !overBookmarksBar(p.x, p.y) && canTearOff(String(ev.active.id));
    if (next !== detachRef.current) {
      detachRef.current = next;
      setDetachId(next ? String(ev.active.id) : null);
    }
    setZone(next ? dropZoneAt(String(ev.active.id), p.x, p.y) : null);
    const out = next && outOfWindow;
    if (out !== outsideRef.current) {
      outsideRef.current = out;
      if (!systemDrag) void window.shell?.tabGhost?.(out ? ghostLook(String(ev.active.id)) : null);
    }
    if (ghostRef.current)
      ghostRef.current.style.transform = `translate(${p.x + 12}px, ${p.y + 12}px)`;
  };

  const endDetach = () => {
    detachRef.current = false;
    if (outsideRef.current && !systemDrag) void window.shell?.tabGhost?.(null);
    outsideRef.current = false;
    setDetachId(null);
    setZone(null);
    document.documentElement.classList.remove('tab-dragging');
  };

  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 6 } });
  const systemSensor = useSensor(SystemDragSensor);
  const sensors = useSensors(systemDrag ? systemSensor : pointerSensor);

  // Groups without tabs disappear; the active tab never hides inside a collapsed group.
  useEffect(() => {
    const st = useStore.getState();
    const pruned = pruneTabGroups(st.tabGroups, st.tabs);
    if (pruned !== st.tabGroups) st.setTabGroups(pruned);
  }, [tabs]);
  useEffect(() => {
    const gid = tabs.find((t) => t.id === activeId)?.groupId;
    const g = gid ? tabGroups.find((x) => x.id === gid) : undefined;
    if (g?.collapsed) useStore.getState().toggleTabGroupCollapsed(g.id);
  }, [activeId, tabs, tabGroups]);
  useEffect(() => {
    if (!tabMenu) setMenuView('main');
  }, [tabMenu]);

  const groupById = new Map(tabGroups.map((g) => [g.id, g]));
  const visibleTabs = tabs.filter((t) => {
    const g = t.groupId ? groupById.get(t.groupId) : undefined;
    return !g?.collapsed;
  });

  const openGroupEditor = (groupId: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setGroupEditor({ groupId, x: r.left, y: r.bottom + 4 });
  };

  const onDragEnd = (ev: DragEndEvent) => {
    setDragPhase('dropped');
    const tearing = detachRef.current;
    let torn = false;
    endDetach();
    // Released over the bookmarks bar: keep the old "drag a tab to bookmark it" gesture.
    const start = pointerStart.current;
    const p = pointerAt(ev.delta);
    if (start && p) {
      const { x, y } = p;
      const hit = document.elementFromPoint(x, y);
      const tab = tabs.find((t) => t.id === String(ev.active.id));
      const drop = tearing && tab ? dropZoneAt(tab.id, x, y) : null;
      if (tab && (drop === 'left' || drop === 'right')) {
        openSplit(tab.id, drop);
      } else if (tearing && tab && !hit?.closest('.bookmarks-bar')) {
        torn = true;
        void tearOffTab(tab.id, p.sx, p.sy);
      } else if (
        hit?.closest('.bookmarks-bar') &&
        tab &&
        /^https?:\/\//i.test(tab.url) &&
        !isTorTab(tab)
      ) {
        addBookmarkWithToast({
          title: tab.title || tab.url,
          url: tab.url,
          folderId: BOOKMARKS_BAR_FOLDER_ID,
        });
      } else if (ev.over && ev.over.id !== ev.active.id) {
        useStore.getState().moveTab(String(ev.active.id), String(ev.over.id));
      }
    }
    // A torn off tab still needs to know where it was dropped.
    if (systemDrag && !torn) void window.shell?.tabDrag?.(false);
    pointerStart.current = null;
    requestAnimationFrame(() => requestAnimationFrame(() => setDragPhase('idle')));
  };

  const sideOf = (id: string): SplitSide | undefined =>
    splits.some((x) => x.left === id)
      ? 'left'
      : splits.some((x) => x.right === id)
        ? 'right'
        : undefined;

  const renderStrip = () => {
    const out: React.ReactNode[] = [];
    const seen = new Set<string>();
    for (const t of tabs) {
      const g = t.groupId ? groupById.get(t.groupId) : undefined;
      if (g && !seen.has(g.id)) {
        seen.add(g.id);
        out.push(
          <TabGroupChip
            key={`group-${g.id}`}
            group={g}
            count={tabs.filter((x) => x.groupId === g.id).length}
            layoutOn={dragPhase === 'idle' && !motionOff}
            onEdit={openGroupEditor}
          />,
        );
      }
      if (g?.collapsed) continue;
      out.push(
        <TabItem
          key={t.id}
          tab={t}
          active={t.id === activeId}
          hot={hotTabs[t.id] || 0}
          motionOff={Boolean(motionOff)}
          layoutOn={dragPhase === 'idle'}
          snapX={dragPhase === 'dropped'}
          onSide={onSide}
          detaching={detachId === t.id}
          tabMotion={tabMotion}
          groupColor={g?.color}
          side={sideOf(t.id)}
          onActivate={setActive}
          onClose={closeTabOrWindow}
          onMenu={(e, id) => setTabMenu({ x: e.clientX, y: e.clientY, tabId: id })}
          onHoverEnter={hoverCard.enter}
          onHoverLeave={hoverCard.leave}
        />,
      );
    }
    return out;
  };

  return (
    <>
      <div
        className="tabs"
        ref={stripRef}
        onWheel={(e) => {
          // The list on the side scrolls by itself. A row does not with an ordinary mouse.
          if (!onSide && !e.shiftKey && !e.ctrlKey) e.currentTarget.scrollLeft += e.deltaY;
        }}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          setNewTabMenu({ x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => {
          if (
            e.dataTransfer.types.includes('text/uri-list') ||
            e.dataTransfer.types.includes('Files')
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const uri = e.dataTransfer.getData('text/uri-list').split('\n')[0]?.trim();
          if (uri) {
            const st = useStore.getState();
            const tab = st.tabs.find((t) => t.id === st.activeId);
            if (isTorTab(tab)) {
              const part = st.tabs.find((t) => t.mode === 'tor')?.partition;
              if (part) st.newTorTab({ url: uri, partition: part });
            } else {
              newTab(uri);
            }
            return;
          }
          const file = e.dataTransfer.files?.[0];
          if (file) {
            const path = (file as File & { path?: string }).path;
            if (path) {
              const fileUrl = path.startsWith('file:')
                ? path
                : `file:///${path.replace(/\\/g, '/').replace(/^\/+/, '')}`;
              newTab(fileUrl);
            }
          }
        }}
      >
        {windowMode === 'normal' ? null : (
          <span
            className="window-tag"
            title={tr(windowMode === 'private' ? 'chrome.privateBanner' : 'chrome.torBanner')}
          >
            {windowMode === 'private' ? (
              <VenetianMask size={15} strokeWidth={2} aria-hidden />
            ) : (
              <Shield size={14} strokeWidth={2} aria-hidden />
            )}
            {tr(windowMode === 'private' ? 'chrome.privateTag' : 'chrome.torTag')}
          </span>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={collision}
          onDragMove={onDragMove}
          onDragStart={(ev) => {
            const e = ev.activatorEvent as PointerEvent;
            pointerStart.current = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY };
            // Pages would swallow pointer moves; let the drag see them everywhere.
            document.documentElement.classList.add('tab-dragging');
            setDragPhase('dragging');
          }}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            endDetach();
            if (systemDrag) void window.shell?.tabDrag?.(false);
            pointerStart.current = null;
            setDragPhase('dropped');
            requestAnimationFrame(() => setDragPhase('idle'));
          }}
        >
          <SortableContext
            items={visibleTabs.map((t) => t.id)}
            strategy={onSide ? rectSortingStrategy : horizontalListSortingStrategy}
          >
            <LayoutGroup id="chrome-tabs">
              <AnimatePresence initial={false} mode="popLayout">
                {renderStrip()}
              </AnimatePresence>
            </LayoutGroup>
          </SortableContext>
        </DndContext>
        <TabHoverCard hover={hoverCard.hover} motionOff={Boolean(motionOff)} />
        <SplitDropZones zone={zone} />
        <TabDragGhost tabId={systemDrag ? null : detachId} ghostRef={ghostRef} />
        <button
          type="button"
          className="tab-add"
          title={tr('tabs.newTabTitle')}
          onClick={() => newTab()}
          // Otherwise the middle button starts scrolling.
          onMouseDown={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          onAuxClick={(e) => {
            if (e.button === 1) void openCopied();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setNewTabMenu({ x: e.clientX, y: e.clientY });
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const target = e.currentTarget;
            const timer = window.setTimeout(() => {
              const r = target.getBoundingClientRect();
              setNewTabMenu({ x: r.left, y: r.bottom + 4 });
            }, 450);
            const clear = () => {
              window.clearTimeout(timer);
              target.removeEventListener('pointerup', clear);
              target.removeEventListener('pointerleave', clear);
            };
            target.addEventListener('pointerup', clear);
            target.addEventListener('pointerleave', clear);
          }}
        >
          <Plus size={15} strokeWidth={1.8} />
        </button>
      </div>

      <TabGroupEditor state={groupEditor} onClose={() => setGroupEditor(null)} />
      <TabSwitcher motionOff={Boolean(motionOff)} />
      <AnimatePresence>
        {newTabMenu && (
          <div
            className="tab-ctx-backdrop"
            onMouseDown={() => setNewTabMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setNewTabMenu(null);
            }}
          >
            <motion.div
              {...MENU_MOTION}
              className="tab-ctx-menu"
              ref={fitMenu}
              style={{ left: newTabMenu.x, top: newTabMenu.y }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  newTab();
                  setNewTabMenu(null);
                }}
              >
                {tr('tabs.newTab')}
                <kbd>Ctrl+T</kbd>
              </button>
              <button
                type="button"
                disabled={torBusy}
                onClick={() => {
                  setNewTabMenu(null);
                  void openTorTab();
                }}
              >
                {tr('tabs.newTorTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewTabMenu(null);
                  void window.shell?.newWindow?.({ boot: 'tor' });
                }}
              >
                {tr('tabs.newTorWindow')}
                <kbd>Shift+Alt+N</kbd>
              </button>
              <hr />
              <button
                type="button"
                onClick={() => {
                  setNewTabMenu(null);
                  patchSettings({ tabsPlace: onSide ? 'top' : 'side' });
                }}
              >
                {tr(onSide ? 'tabs.placeTop' : 'tabs.placeSide')}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {tabMenu && (
          <div
            className="tab-ctx-backdrop"
            onMouseDown={() => setTabMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setTabMenu(null);
            }}
          >
            <motion.div
              {...MENU_MOTION}
              className="tab-ctx-menu"
              ref={fitMenu}
              style={{ left: tabMenu.x, top: tabMenu.y }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {(() => {
                const tab = tabs.find((x) => x.id === tabMenu.tabId);
                const tor = isTorTab(tab);
                const priv = isPrivateTab(tab);
                const st = useStore.getState();
                if (menuView === 'groups' && tab) {
                  return (
                    <>
                      <button type="button" onClick={() => setMenuView('main')}>
                        {tr('tabs.groupBack')}
                      </button>
                      <hr />
                      <button
                        type="button"
                        onClick={() => {
                          const r = { x: tabMenu.x, y: tabMenu.y };
                          const gid = st.createTabGroup(tab.id);
                          setTabMenu(null);
                          if (gid) setGroupEditor({ groupId: gid, ...r });
                        }}
                      >
                        {tr('tabs.groupNew')}
                      </button>
                      {tabGroups
                        .filter((g) => g.id !== tab.groupId)
                        .map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            className="tab-ctx-group-row"
                            onClick={() => {
                              st.addTabToGroup(tab.id, g.id);
                              setTabMenu(null);
                            }}
                          >
                            <span
                              className="tab-group-dot"
                              style={
                                {
                                  '--tab-group-color': `var(--group-${g.color})`,
                                } as React.CSSProperties
                              }
                            />
                            {g.name.trim() || tr('tabs.groupUnnamed')}
                          </button>
                        ))}
                    </>
                  );
                }
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        newTabBeside(tabMenu.tabId);
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.newTabBeside')}
                      <kbd>Ctrl+T</kbd>
                    </button>
                    <button
                      type="button"
                      disabled={tor}
                      onClick={() => {
                        duplicateTab(tabMenu.tabId);
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.duplicate')}
                    </button>
                    <button
                      type="button"
                      disabled={!tab || (!sideOf(tab.id) && !splitNeighbour(st, tab.id))}
                      onClick={() => {
                        const { tabId } = tabMenu;
                        setTabMenu(null);
                        if (sideOf(tabId)) endSplit(tabId);
                        else openSplit(tabId, 'right');
                      }}
                    >
                      {tab && sideOf(tab.id) ? tr('tabs.splitEnd') : tr('tabs.splitOpen')}
                    </button>
                    {!tor && !priv && (
                      <button
                        type="button"
                        disabled={!tab || !/^https?:/i.test(tab.url)}
                        onClick={() => {
                          openOnOtherAccount(tabMenu.tabId);
                          setTabMenu(null);
                        }}
                      >
                        {tab?.second ? tr('tabs.openOnMain') : tr('tabs.openOnSecond')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={tor}
                      onClick={() => {
                        if (tab) pinTab(tab.id);
                        setTabMenu(null);
                      }}
                    >
                      {tab?.pinned ? tr('tabs.unpin') : tr('tabs.pin')}
                    </button>
                    <button
                      type="button"
                      disabled={tor || !tab || tab.url.startsWith('about:')}
                      onClick={() => {
                        if (tab) muteTab(tab.id);
                        setTabMenu(null);
                      }}
                    >
                      {tab?.muted ? tr('tabs.unmute') : tr('tabs.mute')}
                    </button>
                    <button
                      type="button"
                      disabled={tor || !tab?.url || tab.url.startsWith('about:')}
                      onClick={() => {
                        const u = tab?.url;
                        setTabMenu(null);
                        if (u) void openTorTab(u);
                      }}
                    >
                      {tr('tabs.openInTor')}
                    </button>
                    <button
                      type="button"
                      disabled={
                        !tab ||
                        tab.id === activeId ||
                        Boolean(tab.discarded) ||
                        tor ||
                        priv ||
                        !tab.url ||
                        tab.url.startsWith('about:') ||
                        tab.url.startsWith('djxxr://')
                      }
                      onClick={() => {
                        const id = tabMenu.tabId;
                        setTabMenu(null);
                        void sleepTabNow(id);
                      }}
                    >
                      {tr('tabs.sleepNow')}
                    </button>
                    <hr />
                    <button
                      type="button"
                      disabled={!tab || Boolean(tab.pinned)}
                      onClick={() => {
                        if (!tab) return;
                        if (!tabGroups.length) {
                          const r = { x: tabMenu.x, y: tabMenu.y };
                          const gid = st.createTabGroup(tab.id);
                          setTabMenu(null);
                          if (gid) setGroupEditor({ groupId: gid, ...r });
                        } else setMenuView('groups');
                      }}
                    >
                      {tabGroups.length ? tr('tabs.groupAddTo') : tr('tabs.groupNewWithTab')}
                    </button>
                    {tab?.groupId && (
                      <button
                        type="button"
                        onClick={() => {
                          st.removeTabFromGroup(tab.id);
                          setTabMenu(null);
                        }}
                      >
                        {tr('tabs.groupRemoveFrom')}
                      </button>
                    )}
                    <hr />
                    <button
                      type="button"
                      onClick={() => {
                        const id = tabMenu.tabId;
                        void closeManyTabs(
                          tabs.filter((t) => t.id !== id && !t.pinned).map((t) => t.id),
                          () => closeOtherTabs(id),
                        );
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.closeOthers')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const id = tabMenu.tabId;
                        void closeManyTabs(
                          tabs
                            .slice(tabs.findIndex((t) => t.id === id) + 1)
                            .filter((t) => !t.pinned)
                            .map((t) => t.id),
                          () => closeTabsToRight(id),
                        );
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.closeToRight')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void closeTabOrWindow(tabMenu.tabId);
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.closeTab')}
                      <kbd>Ctrl+W</kbd>
                    </button>
                    <hr />
                    <button
                      type="button"
                      disabled={!closedTabs.length || tor || priv}
                      onClick={() => {
                        reopenClosedTab();
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.reopenClosed')}
                      {closedTabs.length ? ` (${closedTabs.length})` : ''}
                      <kbd>Ctrl+Shift+T</kbd>
                    </button>
                  </>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
