import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatOmniboxIdleDisplay, isHttpNavigableUrl, splitOmniboxIdle } from '../lib/url-display';
import { focusPage } from '../lib/tabWebview';
import { useStore, type Bang, type Shortcut, type Tab } from '../store';
import { SuggestList } from '../features/suggest/SuggestList';
import { type SuggestItem } from '../features/suggest/suggestModel';
import { useSuggestField } from '../features/suggest/useSuggestField';

const MAX_SUGGEST = 8;

export type { SuggestItem };

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (raw: string, opts?: { typed?: boolean; fromSuggest?: boolean }) => void;
  onSwitchTab?: (tabId: string) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLInputElement>) => void;
  pageUrl?: string;
  onEditingChange?: (editing: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  disabledSuggest?: boolean;
  placeholder?: string;
  /** Friendly name of an internal Vio page, shown while the field is not focused. */
  idleLabel?: string;
  torMode?: boolean;
  inputId?: string;
  bangs: Bang[];
  shortcuts: Shortcut[];
  tabs: Tab[];
  className?: string;
  children?: React.ReactNode;
};

export function OmniboxSuggest({
  value,
  onChange,
  onSubmit,
  onSwitchTab,
  onContextMenu,
  pageUrl = '',
  onEditingChange,
  onFocusChange,
  disabledSuggest,
  placeholder,
  idleLabel,
  torMode,
  inputId = 'omnibox-input',
  bangs,
  shortcuts,
  tabs,
  className,
}: Props) {
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const dirtyRef = useRef(false);

  const tor = !!torMode || !!disabledSuggest;

  const markDirty = useCallback(() => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      onEditingChange?.(true);
    }
  }, [onEditingChange]);

  const clearDirty = useCallback(() => {
    dirtyRef.current = false;
    onEditingChange?.(false);
  }, [onEditingChange]);

  const pageCanonical = useMemo(() => {
    if (!pageUrl || pageUrl.startsWith('about:')) return '';
    return pageUrl;
  }, [pageUrl]);

  useEffect(() => {
    if (!focused && pageCanonical) {
      dirtyRef.current = false;
    }
  }, [pageCanonical, focused]);

  void bangs;
  void shortcuts;
  void tabs;
  const field = useSuggestField({
    typed: value,
    onTyped: onChange,
    enabled: !tor && focused,
    max: MAX_SUGGEST,
  });
  const { inputRef, rows, active, suffix } = field;

  const show = open && !tor && rows.length > 0;

  // In the same moment as the full address comes in, so that a fast first key replaces it.
  useLayoutEffect(() => {
    if (focused && !dirtyRef.current) inputRef.current?.select();
  }, [focused, value, inputRef]);

  const blurOmnibox = useCallback(() => {
    requestAnimationFrame(() => {
      inputRef.current?.blur();
      focusPage(useStore.getState().activeId);
    });
  }, [inputRef]);

  const runItem = (item: SuggestItem) => {
    setOpen(false);
    field.reset();
    if (item.kind === 'tab' && item.tabId && onSwitchTab) {
      onSwitchTab(item.tabId);
      clearDirty();
      blurOmnibox();
      return;
    }
    if (item.kind === 'completion' && item.url) {
      clearDirty();
      onChange(item.fill || item.title);
      onSubmit(item.url, { typed: true, fromSuggest: true });
      blurOmnibox();
      return;
    }
    if (item.fill && !item.url) {
      onChange(item.fill);
      if (item.kind === 'bang') return;
      clearDirty();
      onSubmit(item.fill, { typed: true, fromSuggest: true });
      blurOmnibox();
      return;
    }
    if (item.url) {
      onChange(item.url);
      clearDirty();
      onSubmit(item.url, { typed: item.kind === 'history', fromSuggest: true });
      blurOmnibox();
      return;
    }
    clearDirty();
    onSubmit(item.title, { typed: true, fromSuggest: true });
    blurOmnibox();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Backspace' ||
      e.key === 'Delete' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      ((e.ctrlKey || e.metaKey) &&
        ['a', 'A', 'z', 'Z', 'x', 'X', 'c', 'C', 'v', 'V', 'Backspace', 'Enter'].includes(e.key))
    ) {
      e.stopPropagation();
    }

    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      field.reset();
      clearDirty();
      onSubmit(value, { typed: false, fromSuggest: false });
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      let raw = value.trim();
      if (!raw) return;
      if (!/^https?:\/\//i.test(raw) && !raw.includes(' ') && !raw.startsWith('!')) {
        raw = raw.replace(/^(www\.)?/i, '');
        if (!/\.[a-z]{2,}$/i.test(raw)) raw = `${raw}.com`;
        raw = `https://www.${raw.replace(/^www\./i, '')}`;
      }
      clearDirty();
      onSubmit(raw, { typed: true });
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (suffix) {
        field.reset();
        return;
      }
      if (open) {
        setOpen(false);
        field.reset();
        return;
      }
      if (dirtyRef.current || (pageCanonical && value !== pageCanonical)) {
        onChange(pageCanonical);
        clearDirty();
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return;
          el.focus();
          el.select();
        });
        return;
      }
      clearDirty();
      inputRef.current?.blur();
      try {
        const wv = document.querySelector(
          'webview[data-tab-id]:not(.hidden, .is-driven)',
        ) as HTMLElement | null;
        wv?.focus?.();
      } catch {}
      return;
    }

    if (tor) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (!open) setOpen(true);
      else if (show) field.move(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }

    if (e.key === 'Tab' && !e.shiftKey && suffix) {
      e.preventDefault();
      e.stopPropagation();
      field.accept();
      inputRef.current?.setSelectionRange(field.display.length, field.display.length);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (active >= 0) {
        runItem(rows[active].item);
        return;
      }
      setOpen(false);
      clearDirty();
      if (field.completedUrl) {
        onChange(field.display);
        onSubmit(field.completedUrl, { typed: true, fromSuggest: true });
      } else {
        onSubmit(value, { typed: true });
      }
      blurOmnibox();
      return;
    }
    if (e.key === 'Delete' && e.shiftKey && active >= 0) {
      e.preventDefault();
      e.stopPropagation();
      const { item } = rows[active];
      if (item.kind !== 'completion') field.remove(item);
    }
  };

  // Readable query / host when blurred; full URL only while the field is focused.
  const inputDisplayValue =
    !focused && isHttpNavigableUrl(value) ? formatOmniboxIdleDisplay(value) : field.display;
  const idleSplit = useMemo(() => {
    if (focused) return null;
    if (!value && idleLabel) return { host: idleLabel, rest: '' };
    return splitOmniboxIdle(value);
  }, [focused, value, idleLabel]);
  /** First click focuses and selects all; mouseup must not collapse that selection. */
  const keepSelectionRef = useRef(false);
  const idleRef = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    if (!idleSplit || !idleRef.current || !inputRef.current) return;
    const cs = getComputedStyle(inputRef.current);
    const el = idleRef.current;
    el.style.font = cs.font;
    el.style.letterSpacing = cs.letterSpacing;
    el.style.paddingLeft = cs.paddingLeft;
    el.style.paddingRight = cs.paddingRight;
  }, [idleSplit, inputRef]);

  return (
    <div className={`omnibox-suggest-wrap ${className || ''}`}>
      <div className={`omnibox-input-stack ${idleSplit ? 'has-idle' : ''}`}>
        <input
          {...field.inputProps}
          id={inputId}
          aria-label={placeholder}
          value={inputDisplayValue}
          onChange={(e) => {
            markDirty();
            field.onInput(e);
            setOpen(true);
          }}
          onMouseUp={(e) => {
            if (!keepSelectionRef.current) return;
            keepSelectionRef.current = false;
            const el = e.currentTarget;
            if (el.selectionStart === el.selectionEnd) el.select();
            e.preventDefault();
          }}
          onMouseDown={(e) => {
            keepSelectionRef.current = !focused;
            if (e.button === 0) setOpen(true);
          }}
          onFocus={(e) => {
            const el = e.currentTarget;
            setFocused(true);
            onFocusChange?.(true);
            field.reset();
            if (pageCanonical && !dirtyRef.current) {
              onChange(pageCanonical);
            }
            requestAnimationFrame(() => {
              if (!dirtyRef.current) el.select();
            });
          }}
          onBlur={() => {
            setFocused(false);
            setOpen(false);
            field.reset();
            onFocusChange?.(false);
            if (!dirtyRef.current) onEditingChange?.(false);
          }}
          onKeyDown={onKeyDown}
          onContextMenu={onContextMenu}
          placeholder={idleSplit ? '' : placeholder}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
        />
        {idleSplit ? (
          <span className="omnibox-idle" aria-hidden ref={idleRef}>
            <span className="omnibox-idle-host">{idleSplit.host}</span>
            <span className="omnibox-idle-rest">{idleSplit.rest}</span>
          </span>
        ) : null}
      </div>

      {show ? (
        <SuggestList
          className="omnibox-suggest"
          rows={rows}
          active={field.highlighted}
          query={value}
          completionSuffix={field.match}
          onPick={runItem}
          onRemove={field.remove}
        />
      ) : null}
    </div>
  );
}
