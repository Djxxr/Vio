import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  SEARCH_ENGINES,
  engineLabel,
  normalizeInput,
  searchHome,
  useStore,
  type SearchEngine,
} from '../store';
import { Select, type SelectGroup } from '../components/ui/Select';
import { useT } from '../i18n';
import { isBootFrameUp } from '../lib/bootFrame';
import { SuggestFavicon, SuggestList } from '../features/suggest/SuggestList';
import { type SuggestItem, type SuggestRow } from '../features/suggest/suggestModel';
import { useSuggestField } from '../features/suggest/useSuggestField';

const ENGINE_GROUP_IDS: { labelKey: string; ids: SearchEngine[] }[] = [
  {
    labelKey: 'widgets.ui.enginesWeb',
    ids: ['brave', 'google', 'bing', 'ddg', 'startpage', 'qwant', 'ecosia', 'swisscows', 'yandex'],
  },
  { labelKey: 'widgets.ui.enginesTor', ids: ['ahmia', 'onionland'] },
  { labelKey: 'widgets.ui.enginesCustom', ids: ['searx', 'custom'] },
];

function EngineIconSelect({
  value,
  onChange,
  reduced,
}: {
  value: SearchEngine;
  onChange: (v: SearchEngine) => void;
  reduced: boolean;
}) {
  const t = useT();
  const settings = useStore((s) => s.settings);

  const groups = useMemo((): SelectGroup[] => {
    const byId = new Map(SEARCH_ENGINES.map((e) => [e.id, e]));
    return ENGINE_GROUP_IDS.map((g) => ({
      label: t(g.labelKey),
      options: g.ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((e) => {
          const url = searchHome({ ...settings, searchEngine: e!.id });
          return {
            value: e!.id,
            label: e!.label.replace(/\s*\(.*\)\s*$/, '').replace(/\s*%s.*/, ''),
            icon: (
              <span className="ui-select-engine-ico">
                <SuggestFavicon url={url} />
              </span>
            ),
          };
        }),
    }));
  }, [settings, t]);

  return (
    <Select
      className="home-engine-select"
      value={value}
      groups={groups}
      onChange={(id) => onChange(id as SearchEngine)}
      aria-label={t('widgets.ui.engineAria', { name: engineLabel(value) })}
      reduced={reduced}
      menuMinWidth={220}
      trigger={
        <span className="home-engine-ico">
          <SuggestFavicon url={searchHome({ ...settings, searchEngine: value })} />
        </span>
      }
    />
  );
}

const MAX_HOME_SUGGEST = 7;

function SuggestCard({
  anchorEl,
  rows,
  active,
  query,
  completionSuffix,
  reduced,
  onPick,
  onRemove,
}: {
  anchorEl: HTMLElement | null;
  rows: SuggestRow[];
  active: number;
  query: string;
  completionSuffix: string;
  reduced: boolean;
  onPick: (item: SuggestItem) => void;
  onRemove: (item: SuggestItem) => void;
}) {
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);

  const shown = rows.length > 0;
  useLayoutEffect(() => {
    if (!anchorEl || !shown) return;
    const update = () => {
      const r = anchorEl.getBoundingClientRect();
      setBox({ left: r.left, top: r.bottom, width: r.width });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(anchorEl);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorEl, shown]);

  if (!box) return null;
  return createPortal(
    <AnimatePresence>
      {rows.length > 0 && (
        <motion.div
          key="home-suggest"
          className="home-suggest-card"
          style={{
            position: 'fixed',
            left: box.left,
            top: box.top,
            width: box.width,
            maxHeight: Math.max(160, window.innerHeight - box.top - 16),
          }}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scaleY: 0.96 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scaleY: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scaleY: 0.98 }}
          transition={
            reduced ? { duration: 0.1 } : { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }
          }
        >
          <SuggestList
            rows={rows}
            active={active}
            query={query}
            completionSuffix={completionSuffix}
            onPick={onPick}
            onRemove={onRemove}
          />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function SearchWidget({
  onGo,
  reduced,
  size = 'L',
  inert = false,
}: {
  onGo: (url: string, query?: string) => void;
  reduced: boolean;
  size?: 'S' | 'M' | 'L';
  inert?: boolean;
}) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const bangs = useStore((s) => s.bangs);
  const patchSettings = useStore((s) => s.patchSettings);

  const [q, setQ] = useState('');
  const [focused, setFocused] = useState(false);
  /** The field has focus on every new tab, so the list waits for typing, a click or an arrow key. */
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [inPreviewDom, setInPreviewDom] = useState(false);

  useLayoutEffect(() => {
    setInPreviewDom(!!formRef.current?.closest('.home-preview-virtual'));
  }, []);

  const inPreview = inert || inPreviewDom;
  // Focus makes the browser settle everything at once, so in a window just being drawn it comes after the
  // first picture.
  const [early] = useState(isBootFrameUp);
  useEffect(() => {
    if (!early) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        const at = document.activeElement;
        if (!at || at === document.body) formRef.current?.querySelector('input')?.focus();
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [early]);
  const field = useSuggestField({
    typed: q,
    onTyped: setQ,
    enabled: !inPreview && focused && open,
    max: MAX_HOME_SUGGEST,
  });
  const { rows, active, suffix } = field;

  const showSuggest = !inPreview && focused && open && rows.length > 0;
  const placeholder = t('home.searchPlaceholder');

  const run = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const url = normalizeInput(text, settings, bangs);
    onGo(url, /^https?:/i.test(text) ? undefined : text);
  };

  const pick = (item: SuggestItem) => {
    setOpen(false);
    field.reset();
    if (item.kind === 'tab' && item.tabId) {
      const st = useStore.getState();
      st.setActive(item.tabId);
      st.setView('browser');
      return;
    }
    if (item.kind === 'bang' && item.fill) {
      setQ(item.fill);
      return;
    }
    if (item.url) {
      onGo(item.url);
      return;
    }
    run(item.fill || item.title);
  };

  return (
    <form
      ref={formRef}
      className={`home-search hw-search hw-size-${size} ${focused ? 'is-focus' : ''}${showSuggest ? ' is-open' : ''}`}
      style={{
        width: '100%',
        minWidth: 'min(540px, 90vw)',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const item = active >= 0 ? rows[active]?.item : null;
        if (item) pick(item);
        else if (field.completedUrl) onGo(field.completedUrl);
        else run(q);
      }}
    >
      <div className="home-search-inner" ref={innerRef}>
        {settings.homeShowEngine !== false && (
          <EngineIconSelect
            value={settings.searchEngine}
            reduced={reduced}
            onChange={(searchEngine) => patchSettings({ searchEngine })}
          />
        )}
        <input
          autoFocus={!inPreview && !early}
          tabIndex={inPreview ? -1 : undefined}
          readOnly={inPreview}
          {...field.inputProps}
          onChange={(e) => {
            if (inPreview) return;
            field.onInput(e);
            setOpen(true);
          }}
          onFocus={() => {
            if (!inPreview) setFocused(true);
          }}
          onMouseDown={(e) => {
            if (!inPreview && e.button === 0) setOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            setOpen(false);
            field.reset();
          }}
          onKeyDown={(e) => {
            if (inPreview) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) setOpen(true);
              else if (rows.length) field.move(e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Tab' && !e.shiftKey && (suffix || active >= 0)) {
              e.preventDefault();
              field.accept();
              e.currentTarget.setSelectionRange(field.display.length, field.display.length);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (suffix || active >= 0) field.reset();
              else if (showSuggest) setOpen(false);
              else if (q) setQ('');
              else e.currentTarget.blur();
            }
          }}
          role="combobox"
          aria-expanded={showSuggest}
          aria-autocomplete="list"
          placeholder={placeholder}
          spellCheck={false}
        />
      </div>

      {!inPreview && (
        <SuggestCard
          anchorEl={innerRef.current}
          rows={showSuggest ? rows : []}
          active={field.highlighted}
          query={q}
          completionSuffix={field.match}
          reduced={reduced}
          onPick={pick}
          onRemove={field.remove}
        />
      )}
    </form>
  );
}
