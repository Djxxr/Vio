import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';

export type NameAsk = {
  x: number;
  y: number;
  label: string;
  initial?: string;
  /** What an empty name means. Without it an empty name cannot be saved. */
  emptyHint?: string;
  onSave: (name: string) => void;
};

/** Asks for a name next to the clicked item (`window.prompt` does not exist in Electron). */
export function NameDialog({ ask, onClose }: { ask: NameAsk; onClose: () => void }) {
  const t = useT();
  const [value, setValue] = useState(ask.initial ?? '');
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector('input')?.select();
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', outside);
    return () => window.removeEventListener('mousedown', outside);
  }, [onClose]);
  return (
    <form
      ref={ref}
      className="bookmark-popover name-dialog"
      style={{ left: Math.max(8, Math.min(ask.x, window.innerWidth - 300)), top: ask.y }}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() || ask.emptyHint) ask.onSave(value.trim());
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <label className="bookmark-field">
        <span>{ask.label}</span>
        <input
          value={value}
          placeholder={ask.emptyHint}
          autoFocus
          spellCheck={false}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <div className="bookmark-pop-actions-right">
        <button type="button" className="sbtn ghost" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="sbtn primary" disabled={!value.trim() && !ask.emptyHint}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
