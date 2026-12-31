import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getAsk, subscribeAsk } from '../../lib/ask';
import { useT } from '../../i18n';

export function AskHost() {
  const t = useT();
  const question = useSyncExternalStore(subscribeAsk, getAsk);
  const box = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!question) return;
    box.current?.showModal();
    // Enter must not throw anything away by itself.
    const first = question.danger ? '[type=button]' : '[type=submit]';
    box.current?.querySelector<HTMLElement>(first)?.focus();
  }, [question]);

  if (!question) return null;
  const [title, ...rest] = question.text.split('\n').filter(Boolean);
  return (
    <dialog
      ref={box}
      className="ask"
      aria-labelledby="ask-title"
      onCancel={(e) => {
        e.preventDefault();
        question.answer(false);
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) question.answer(false);
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          question.answer(true);
        }}
      >
        <h2 id="ask-title">{title}</h2>
        {rest.length > 0 && <p>{rest.join(' ')}</p>}
        <div className="ask-actions">
          <button type="button" onClick={() => question.answer(false)}>
            {t('common.cancel')}
          </button>
          <button type="submit" className={question.danger ? 'is-danger' : 'is-main'}>
            {question.yes}
          </button>
        </div>
      </form>
    </dialog>
  );
}
