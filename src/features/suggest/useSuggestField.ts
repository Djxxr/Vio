import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  completesAfterInput,
  ghostNavigateUrl,
  matchOmniboxGhost,
  normalizeGhostFill,
  topSiteFill,
} from '../../lib/omniboxGhost';
import { isSkippableSuggestUrl } from '../../lib/url-display';
import { buildSuggestRows, itemDisplay, type SuggestItem, type SuggestRow } from './suggestModel';
import { useSuggestions } from './useSuggestions';

/**
 * Shared behaviour of the address bar and the home search field.
 * The list always answers what the user typed: arrowing previews a row in the field without a new
 * query, and the rows stay pinned meanwhile. A completed address sits in the field as selected text
 * after the caret, so typing goes on over it and Backspace drops only the completed part.
 */
export function useSuggestField({
  typed,
  onTyped,
  enabled,
  max,
}: {
  typed: string;
  onTyped: (text: string) => void;
  enabled: boolean;
  max: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pinned, setPinned] = useState<SuggestRow[] | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [completing, setCompleting] = useState(false);
  const [composing, setComposing] = useState(false);

  const { completion, items, remote, remove: removeItem } = useSuggestions(typed, { enabled });
  const fill = enabled ? completion?.fill || topSiteFill(typed) : null;
  const match = matchOmniboxGhost(typed, fill);

  const liveRows = useMemo(() => {
    const host = match && fill ? normalizeGhostFill(fill) : '';
    const best: SuggestItem | null = host
      ? { kind: 'completion', title: typed + match, fill: host, url: `https://${host}` }
      : null;
    return buildSuggestRows({ best, items, remote, max, skip: isSkippableSuggestUrl });
  }, [items, remote, match, fill, typed, max]);

  const rows = pinned ?? liveRows;
  const active = Math.min(cursor, rows.length - 1);
  const suffix = completing && !composing && active < 0 ? match : '';
  const display = active >= 0 ? itemDisplay(rows[active].item) : typed + suffix;

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!suffix || !el || document.activeElement !== el) return;
    el.setSelectionRange(typed.length, typed.length + suffix.length, 'backward');
  }, [typed, suffix]);

  const leaveList = () => {
    setPinned(null);
    setCursor(-1);
  };

  const accept = () => {
    leaveList();
    setCompleting(false);
    onTyped(display);
  };

  return {
    inputRef,
    rows,
    active,
    /** Row Enter would open: the arrowed one, or the address completed in the field. */
    highlighted: active < 0 && suffix && rows[0]?.item.kind === 'completion' ? 0 : active,
    display,
    match,
    suffix,
    completedUrl: suffix && fill ? ghostNavigateUrl(typed, fill) : null,
    accept,
    leaveList,
    /** Back to exactly what was typed. */
    reset: () => {
      leaveList();
      setCompleting(false);
    },
    move: (step: 1 | -1) => {
      const from = active < 0 && suffix ? 0 : active;
      const next = Math.max(-1, Math.min(rows.length - 1, from + step));
      if (next < 0) {
        leaveList();
        setCompleting(false);
        return;
      }
      setPinned(rows);
      setCursor(next);
    },
    remove: (item: SuggestItem) => {
      setPinned((p) => p && p.filter((r) => r.item !== item));
      void removeItem(item);
    },
    inputProps: {
      ref: inputRef,
      value: display,
      onSelect: (e: React.SyntheticEvent<HTMLInputElement>) => {
        if (!suffix) return;
        const { selectionStart, selectionEnd } = e.currentTarget;
        if (selectionStart === typed.length && selectionEnd === display.length) return;
        accept();
      },
      onCompositionStart: () => setComposing(true),
      onCompositionEnd: () => setComposing(false),
    },
    onInput: (e: React.ChangeEvent<HTMLInputElement>) => {
      const el = e.currentTarget;
      leaveList();
      setCompleting(
        completesAfterInput(
          (e.nativeEvent as InputEvent).inputType,
          el.selectionStart ?? 0,
          el.value.length,
        ),
      );
      onTyped(el.value);
    },
  };
}
