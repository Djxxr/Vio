import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';

type Ask = { askId: string; name: string; site: string; kind: string };

function Card({ ask, onDone }: { ask: Ask; onDone: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 12, top: 12 });
  const answer = (said: 'once' | 'site' | 'no') => {
    void window.shell?.extensionsGuardAnswer?.(ask.askId, said);
    onDone();
  };

  useLayoutEffect(() => {
    const r = document.querySelector('.bar .omnibox')?.getBoundingClientRect();
    if (r && r.width) setPos({ left: Math.round(r.left), top: Math.round(r.bottom + 8) });
    // The card, not a button: Escape works and Enter cannot allow anything by accident.
    ref.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      answer('no');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="perm-pop guard-pop"
      role="alertdialog"
      aria-labelledby="guard-title"
      aria-describedby="guard-text"
      style={{ left: pos.left, top: pos.top }}
    >
      <strong id="guard-title">
        {t(`guard.${ask.kind === 'bank' || ask.kind === 'payment' ? ask.kind : 'signin'}`, {
          site: ask.site,
        })}
      </strong>
      <p className="perm-pop-text" id="guard-text">
        {t('guard.text', { name: ask.name })}
      </p>
      <div className="perm-pop-actions">
        <button type="button" className="sbtn ghost" onClick={() => answer('site')}>
          {t('guard.site')}
        </button>
        <button type="button" className="sbtn ghost" onClick={() => answer('once')}>
          {t('guard.once')}
        </button>
        <button type="button" className="sbtn primary" onClick={() => answer('no')}>
          {t('guard.no')}
        </button>
      </div>
    </div>
  );
}

/** Asks before an extension that drives a page touches a bank, a payment or a sign-in page. */
export function GuardPrompt() {
  const [asks, setAsks] = useState<Ask[]>([]);
  useEffect(
    () =>
      window.shell?.onExtensionsGuardAsk?.(({ askId, name, site, kind }) =>
        setAsks((list) => {
          const rest = list.filter((a) => a.askId !== askId);
          return name && site ? [...rest, { askId, name, site, kind: kind || 'signin' }] : rest;
        }),
      ),
    [],
  );
  const ask = asks[0];
  if (!ask) return null;
  const done = () => setAsks((list) => list.filter((a) => a.askId !== ask.askId));
  return createPortal(<Card key={ask.askId} ask={ask} onDone={done} />, document.body);
}
