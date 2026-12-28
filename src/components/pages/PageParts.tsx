import type { ReactNode, Ref } from 'react';
import { Search, X } from 'lucide-react';
import { useT } from '../../i18n';

/** One page of Vio's own: a title, its tools, and a scrolling body. */
export function Page({
  title,
  tools,
  children,
  className,
  bodyRef,
}: {
  title: string;
  tools?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className={`pg-page${className ? ` ${className}` : ''}`}>
      <header className="pg-head">
        <h1>{title}</h1>
        {tools ? <div className="pg-tools">{tools}</div> : null}
      </header>
      <div className="pg-body" ref={bodyRef}>
        {children}
      </div>
    </div>
  );
}

export function PageSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const t = useT();
  return (
    <label className="pg-search">
      <Search size={16} strokeWidth={1.6} aria-hidden />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return;
          e.preventDefault();
          e.stopPropagation();
          onChange('');
        }}
      />
      {value ? (
        <button
          type="button"
          className="pg-icon"
          aria-label={t('common.clear')}
          onClick={() => onChange('')}
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      ) : null}
    </label>
  );
}

export function PageEmpty({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="pg-empty">
      <h2>{title}</h2>
      {hint ? <p>{hint}</p> : null}
      {children}
    </div>
  );
}
