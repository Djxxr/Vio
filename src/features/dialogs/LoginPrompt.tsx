import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { Input } from '../../components/ui/Input';
import { webContentsIdOf } from '../../lib/tabWebview';
import { isShownTab, useStore } from '../../store';
import { ErrorNote, PasswordInput } from '../../components/passwords/shared';

type Ask = {
  askId: string;
  cancel?: boolean;
  host?: string;
  proxy?: boolean;
  again?: boolean;
  insecure?: boolean;
  webContentsId?: number;
};

function Card({ ask, onDone }: { ask: Ask; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [pos, setPos] = useState({ left: 56, top: 64 });
  const first = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const r = document.querySelector('.bar .omnibox')?.getBoundingClientRect();
    if (r?.width) setPos({ left: Math.round(r.left), top: Math.round(r.bottom + 8) });
    first.current?.focus();
  }, []);

  const answer = (value: { name: string; password: string } | null) => {
    void window.shell?.loginRespond?.(ask.askId, value);
    onDone();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    answer({ name, password });
  };

  return (
    <form
      className="perm-pop login-pop"
      role="alertdialog"
      aria-label={t('loginAsk.title')}
      style={pos}
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        answer(null);
      }}
    >
      <p className="perm-pop-text">
        {t(ask.proxy ? 'loginAsk.proxy' : 'loginAsk.site')} <strong>{ask.host}</strong>
      </p>
      {ask.insecure && <p className="login-pop-note">{t('loginAsk.insecure')}</p>}
      <ErrorNote text={ask.again ? t('loginAsk.again') : ''} />
      <Input
        ref={first}
        aria-label={t('loginAsk.name')}
        placeholder={t('loginAsk.name')}
        autoComplete="off"
        spellCheck={false}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <PasswordInput
        aria-label={t('loginAsk.password')}
        placeholder={t('loginAsk.password')}
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="perm-pop-actions">
        <button type="button" className="sbtn ghost" onClick={() => answer(null)}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="sbtn primary">
          {t('loginAsk.submit')}
        </button>
      </div>
    </form>
  );
}

/** Asked by a site or a proxy itself, not by a form on a page. One at a time. */
export function LoginPrompt() {
  const [asks, setAsks] = useState<Ask[]>([]);
  useEffect(
    () =>
      window.shell?.onLoginAsk?.((ask) =>
        setAsks((list) => [
          ...list.filter((x) => x.askId !== ask.askId),
          ...(ask.cancel ? [] : [ask]),
        ]),
      ),
    [],
  );
  // Over another tab it would look like a question of that one.
  const shown = useStore((s) =>
    s.tabs
      .filter((tab) => isShownTab(s, tab.id))
      .map((tab) => tab.id)
      .join(),
  );
  const pages = shown.split(',').map(webContentsIdOf);
  const ask = asks.find((x) => pages.includes(x.webContentsId ?? null));
  if (!ask) return null;
  return createPortal(
    <Card
      key={ask.askId}
      ask={ask}
      onDone={() => setAsks((list) => list.filter((x) => x !== ask))}
    />,
    document.body,
  );
}
