import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { moveTile, tilesOf, type ShortcutTile } from '../lib/shortcutTiles';
import { useStore } from '../store';
import { useT } from '../i18n';
import { SiteGlyph } from '../components/SiteGlyph';

const MAX_DOCK = 12;
const POP_W = 280;
const POP_H = 270;
const POP_GAP = 8;

function ShortcutIcon({ url, label }: { url: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    void (async () => {
      const cached = await window.shell?.faviconCacheGet?.(url);
      if (cancelled) return;
      if (typeof cached === 'string' && cached.startsWith('data:')) {
        setSrc(cached);
        return;
      }
      try {
        const put = await window.shell?.faviconCachePut?.(url, '');
        if (!cancelled && typeof put === 'string' && put.startsWith('data:')) setSrc(put);
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (src) {
    return (
      <img className="home-dock-fav" src={src} alt="" title={label} onError={() => setSrc(null)} />
    );
  }
  return (
    <span className="home-dock-letter" aria-hidden>
      <SiteGlyph url={url} label={label} size={24} />
    </span>
  );
}

function normalizeUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withProto);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Prefer below the anchor; flip above when there is not enough room. */
function placeUnderOrAbove(anchor: DOMRect, popW: number, popH: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 8;
  const left = Math.min(
    Math.max(pad, anchor.left + anchor.width / 2 - popW / 2),
    Math.max(pad, vw - popW - pad),
  );
  const spaceBelow = vh - anchor.bottom - pad;
  const openUp = spaceBelow < popH + POP_GAP && anchor.top > spaceBelow;
  let top = openUp ? anchor.top - popH - POP_GAP : anchor.bottom + POP_GAP;
  top = Math.min(Math.max(pad, top), Math.max(pad, vh - popH - pad));
  return { left, top, openUp };
}

function ShortcutForm({
  initialLabel,
  initialUrl,
  initialGroup = '',
  focusGroup = false,
  groups,
  onSave,
  onCancel,
  title,
  anchorEl,
}: {
  initialLabel: string;
  initialUrl: string;
  initialGroup?: string;
  focusGroup?: boolean;
  /** Names of the groups there are. */
  groups: string[];
  onSave: (label: string, url: string, group: string | undefined) => void;
  onCancel: () => void;
  title: string;
  anchorEl: HTMLElement | null;
}) {
  const t = useT();
  const [label, setLabel] = useState(initialLabel);
  const [url, setUrl] = useState(initialUrl);
  const [group, setGroup] = useState(initialGroup);
  const [err, setErr] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const groupRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const formId = useId();

  useLayoutEffect(() => {
    if (!anchorEl) return;
    const update = () => {
      const r = anchorEl.getBoundingClientRect();
      const measured = panelRef.current?.getBoundingClientRect();
      const popW = measured?.width || POP_W;
      const popH = measured?.height || POP_H;
      const next = placeUnderOrAbove(r, popW, popH);
      setPos({ left: next.left, top: next.top });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorEl, err]);

  useEffect(() => {
    // Defer so the portal is mounted before focusing.
    const id = window.requestAnimationFrame(() =>
      (focusGroup ? groupRef : labelRef).current?.focus(),
    );
    return () => window.cancelAnimationFrame(id);
  }, [focusGroup]);

  const submit = () => {
    const name = label.trim();
    const href = normalizeUrl(url);
    if (!name) {
      setErr(t('widgets.ui.shortcuts.nameRequired'));
      return;
    }
    if (!href) {
      setErr(t('widgets.ui.shortcuts.invalidUrl'));
      return;
    }
    onSave(name, href, group.trim() || undefined);
  };

  if (!anchorEl) return null;

  const box =
    pos ??
    (() => {
      const r = anchorEl.getBoundingClientRect();
      const next = placeUnderOrAbove(r, POP_W, POP_H);
      return { left: next.left, top: next.top };
    })();

  return createPortal(
    <div
      ref={panelRef}
      className="home-dock-popover"
      role="dialog"
      aria-labelledby={formId}
      style={{ position: 'fixed', left: box.left, top: box.top, zIndex: 90 }}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      }}
    >
      <strong id={formId}>{title}</strong>
      <label>
        {t('widgets.ui.shortcuts.name')}
        <input
          ref={labelRef}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          spellCheck={false}
        />
      </label>
      <label>
        {t('widgets.ui.shortcuts.url')}
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://"
          spellCheck={false}
        />
      </label>
      <label>
        {t('widgets.ui.shortcuts.group')}
        <input
          ref={groupRef}
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          placeholder={t('widgets.ui.shortcuts.groupHint')}
          maxLength={24}
          spellCheck={false}
        />
      </label>
      {groups.length ? (
        <div className="home-dock-popover-groups">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              className={g === group.trim() ? 'on' : ''}
              onClick={() => setGroup(g === group.trim() ? '' : g)}
            >
              {g}
            </button>
          ))}
        </div>
      ) : null}
      {err && <p className="home-dock-popover-err">{err}</p>}
      <div className="home-dock-popover-actions">
        <button type="button" className="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="button" className="primary" onClick={submit}>
          {initialLabel ? t('common.save') : t('common.add')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

type Menu = { x: number; y: number } & ({ id: string } | { group: string });
type Form =
  | { mode: 'add' }
  | { mode: 'edit'; id: string; group?: boolean }
  | { mode: 'rename'; group: string };

/** One shortcut or one group in the row; it can be dragged to another place. */
function Tile({
  tile,
  onOpen,
  onMenu,
  bindRef,
}: {
  tile: ShortcutTile;
  onOpen: (el: HTMLElement) => void;
  onMenu: (e: ReactMouseEvent) => void;
  bindRef: (el: HTMLButtonElement | null) => void;
}) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: tile.key,
  });
  const [first] = tile.items;
  const name = tile.group ?? first.label;
  return (
    <button
      type="button"
      className={`home-dock-item${isDragging ? ' is-dragging' : ''}`}
      ref={(el) => {
        setNodeRef(el);
        bindRef(el);
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      title={tile.group ? `${name} (${tile.items.length})` : name}
      {...attributes}
      {...listeners}
      onClick={(e) => onOpen(e.currentTarget)}
      onContextMenu={onMenu}
    >
      <span className={`home-dock-ico${tile.group ? ' is-group' : ''}`}>
        {tile.group ? (
          tile.items.slice(0, 4).map((s) => <ShortcutIcon key={s.id} url={s.url} label={s.label} />)
        ) : (
          <ShortcutIcon url={first.url} label={first.label} />
        )}
      </span>
      <span className="home-dock-label">{name}</span>
    </button>
  );
}

export function ShortcutsWidget({
  onGo,
  size = 'L',
}: {
  onGo: (url: string) => void;
  size?: 'S' | 'M' | 'L';
}) {
  const t = useT();
  const shortcuts = useStore((s) => s.shortcuts);
  const addShortcut = useStore((s) => s.addShortcut);
  const removeShortcut = useStore((s) => s.removeShortcut);
  const patchShortcut = useStore((s) => s.patchShortcut);
  const setShortcuts = useStore((s) => s.setShortcuts);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [opened, setOpened] = useState<{ group: string; el: HTMLElement } | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    if (!menu && !form && !opened) return;
    const closeAll = () => {
      setMenu(null);
      setForm(null);
      setOpened(null);
    };
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest?.('.home-dock-popover, .home-dock-ctx, .home-dock-folder')) closeAll();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu, form, opened]);

  const tiles = tilesOf(shortcuts);
  const shown = tiles.slice(0, MAX_DOCK);
  const groups = tiles.flatMap((x) => (x.group ? [x.group] : []));
  const folder = opened && tiles.find((x) => x.group === opened.group);
  const editing = form?.mode === 'edit' ? shortcuts.find((s) => s.id === form.id) : null;

  const openForm = (next: Form, el: HTMLElement | null | undefined) => {
    setMenu(null);
    setOpened(null);
    setAnchor(el ?? addRef.current);
    setForm(next);
  };
  const tileOf = (id: string) =>
    tileRefs.current.get(tiles.find((x) => x.items.some((s) => s.id === id))?.key ?? '');
  const regroup = (from: string, to: string | undefined) =>
    setShortcuts(shortcuts.map((s) => (s.group === from ? { ...s, group: to } : s)));
  const onMenu = (e: ReactMouseEvent, of: { id: string } | { group: string }) => {
    e.preventDefault();
    setForm(null);
    setMenu({ ...of, x: e.clientX, y: e.clientY });
  };
  const menuShortcut = menu && 'id' in menu ? shortcuts.find((s) => s.id === menu.id) : null;
  const item = (label: string, run: () => void, danger = false) => (
    <button
      type="button"
      className={danger ? 'danger' : undefined}
      onClick={() => {
        setMenu(null);
        run();
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <nav
        className={`home-dock hw-shortcuts hw-size-${size}`}
        aria-label={t('widgets.ui.shortcuts.appsAria')}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => setOpened(null)}
          onDragEnd={({ active, over }) => {
            if (over) setShortcuts(moveTile(shortcuts, String(active.id), String(over.id)));
          }}
        >
          <SortableContext items={shown.map((x) => x.key)} strategy={rectSortingStrategy}>
            {shown.map((tile) => (
              <Tile
                key={tile.key}
                tile={tile}
                bindRef={(el) => {
                  if (el) tileRefs.current.set(tile.key, el);
                  else tileRefs.current.delete(tile.key);
                }}
                onOpen={(el) => {
                  const { group } = tile;
                  if (!group) onGo(tile.items[0].url);
                  else setOpened((now) => (now?.group === group ? null : { group, el }));
                }}
                onMenu={(e) => onMenu(e, tile.group ? { group: tile.group } : tile.items[0])}
              />
            ))}
          </SortableContext>
        </DndContext>
        {shown.length < MAX_DOCK && (
          <button
            ref={addRef}
            type="button"
            className="home-dock-add"
            onClick={() => openForm({ mode: 'add' }, addRef.current)}
            title={t('widgets.ui.shortcuts.addTitle')}
          >
            <span className="home-dock-ico">+</span>
            <span className="home-dock-label">{t('common.add')}</span>
          </button>
        )}
      </nav>

      {folder && opened ? (
        <Folder tile={folder} anchor={opened.el} onGo={onGo} onMenu={onMenu} />
      ) : null}

      {form && form.mode !== 'rename' && (form.mode === 'add' || editing) ? (
        <ShortcutForm
          key={form.mode === 'edit' ? form.id : 'add'}
          title={t(editing ? 'widgets.ui.shortcuts.editTitle' : 'widgets.ui.shortcuts.newTitle')}
          initialLabel={editing?.label ?? ''}
          initialUrl={editing?.url ?? 'https://'}
          initialGroup={editing?.group}
          focusGroup={form.mode === 'edit' && form.group}
          groups={groups}
          anchorEl={anchor}
          onCancel={() => setForm(null)}
          onSave={(label, url, group) => {
            if (editing) patchShortcut(editing.id, { label, url, group });
            else addShortcut({ label, url, ...(group ? { group } : {}) });
            setForm(null);
          }}
        />
      ) : null}

      {form?.mode === 'rename' ? (
        <NameForm
          value={form.group}
          anchorEl={anchor}
          onCancel={() => setForm(null)}
          onSave={(name) => {
            regroup(form.group, name);
            setForm(null);
          }}
        />
      ) : null}

      {menu &&
        createPortal(
          <div
            className="home-dock-ctx"
            role="menu"
            style={{
              left: Math.min(menu.x, window.innerWidth - 190),
              top: Math.min(menu.y, window.innerHeight - 170),
            }}
          >
            {'group' in menu ? (
              <>
                {item(t('widgets.ui.shortcuts.groupRename'), () =>
                  openForm(
                    { mode: 'rename', group: menu.group },
                    tileRefs.current.get(`group:${menu.group}`),
                  ),
                )}
                {item(t('widgets.ui.shortcuts.ungroup'), () => regroup(menu.group, undefined))}
              </>
            ) : menuShortcut ? (
              <>
                {item(t('common.edit'), () =>
                  openForm({ mode: 'edit', id: menuShortcut.id }, tileOf(menuShortcut.id)),
                )}
                {menuShortcut.group
                  ? item(t('widgets.ui.shortcuts.groupOut'), () =>
                      patchShortcut(menuShortcut.id, { group: undefined }),
                    )
                  : item(t('widgets.ui.shortcuts.groupAdd'), () =>
                      openForm(
                        { mode: 'edit', id: menuShortcut.id, group: true },
                        tileOf(menuShortcut.id),
                      ),
                    )}
                {item(t('common.remove'), () => removeShortcut(menuShortcut.id), true)}
              </>
            ) : null}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Shortcuts of a group, shown over the page next to its tile. */
function Folder({
  tile,
  anchor,
  onGo,
  onMenu,
}: {
  tile: ShortcutTile;
  anchor: HTMLElement;
  onGo: (url: string) => void;
  onMenu: (e: ReactMouseEvent, of: { id: string }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const own = ref.current?.getBoundingClientRect();
    if (own) setPos(placeUnderOrAbove(anchor.getBoundingClientRect(), own.width, own.height));
  }, [anchor, tile.items.length]);
  return createPortal(
    <div
      ref={ref}
      className="home-dock-folder"
      role="dialog"
      aria-label={tile.group}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
    >
      <strong>{tile.group}</strong>
      <div>
        {tile.items.map((s) => (
          <button
            key={s.id}
            type="button"
            className="home-dock-item"
            title={s.label}
            onClick={() => onGo(s.url)}
            onContextMenu={(e) => onMenu(e, s)}
          >
            <span className="home-dock-ico">
              <ShortcutIcon url={s.url} label={s.label} />
            </span>
            <span className="home-dock-label">{s.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

function NameForm({
  value,
  anchorEl,
  onSave,
  onCancel,
}: {
  value: string;
  anchorEl: HTMLElement | null;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(value);
  if (!anchorEl) return null;
  const pos = placeUnderOrAbove(anchorEl.getBoundingClientRect(), POP_W, 130);
  return createPortal(
    <form
      className="home-dock-popover"
      style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 90 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name.trim());
      }}
    >
      <label>
        {t('widgets.ui.shortcuts.groupEdit')}
        <input
          autoFocus
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
        />
      </label>
      <div className="home-dock-popover-actions">
        <button type="button" className="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="primary" disabled={!name.trim()}>
          {t('common.save')}
        </button>
      </div>
    </form>,
    document.body,
  );
}
