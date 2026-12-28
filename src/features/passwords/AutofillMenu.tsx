import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Lock, RefreshCw, Settings2, UserRound } from 'lucide-react';
import { useT } from '../../i18n';
import { useStore } from '../../store';
import {
  closeAutofillMenu,
  menuRows,
  pickRow,
  refreshAfterUnlock,
  regenerate,
  useAutofillMenu,
  type AutofillMenuState,
} from './autofill';

const WIDTH = 300;
const ROW = 48;
const GAP = 4;
const EDGE = 8;

function place(menu: AutofillMenuState) {
  const height = Math.min(menuRows(menu), 5) * ROW + (menu.locked ? 104 : 0) + 44;
  const { rect } = menu;
  const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - WIDTH - EDGE));
  const below = rect.top + rect.height + GAP;
  const top = below + height > window.innerHeight - EDGE ? rect.top - GAP - height : below;
  return { left, top: Math.max(EDGE, top), width: WIDTH };
}

function UnlockRow() {
  const t = useT();
  const [master, setMaster] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!master || busy) return;
    setBusy(true);
    const res = await window.shell?.passwordsUnlock?.(master);
    setBusy(false);
    setMaster('');
    if (res?.ok) await refreshAfterUnlock();
    else {
      setError(res?.error || t('passwords.unlockFailed'));
      inputRef.current?.focus();
    }
  };
  return (
    <form className="pw-menu-unlock" onSubmit={(e) => void submit(e)}>
      <label htmlFor="pw-menu-master">
        <Lock size={13} strokeWidth={1.75} aria-hidden /> {t('passwords.menuLocked')}
      </label>
      <div>
        <input
          ref={inputRef}
          id="pw-menu-master"
          type="password"
          autoComplete="off"
          value={master}
          placeholder={t('settings.passwords.masterPassword')}
          onChange={(e) => setMaster(e.target.value)}
        />
        <button type="submit" disabled={!master || busy}>
          {t('settings.passwords.unlock')}
        </button>
      </div>
      {error ? <span role="alert">{error}</span> : null}
    </form>
  );
}

const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '');

/** Account list under a login field. Drawn by the browser, not by the page. */
export function AutofillMenu({ activeId }: { activeId: string }) {
  const t = useT();
  const menu = useAutofillMenu((s) => s.menu);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => closeAutofillMenu(), [activeId]);

  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) closeAutofillMenu();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAutofillMenu();
    };
    const close = () => closeAutofillMenu();
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    const off = window.shell?.onPasswordsLocked?.(close);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
      off?.();
    };
  }, [menu]);

  if (!menu || menu.tabId !== activeId) return null;
  const shift = menu.generated ? 1 : 0;

  return createPortal(
    <div
      ref={ref}
      className="pw-menu"
      style={place(menu)}
      role="listbox"
      aria-label={t('passwords.menuLabel')}
    >
      <div className="pw-menu-rows">
        {menu.generated ? (
          <div className={`pw-menu-row${menu.active === 0 ? ' on' : ''}`}>
            <button
              type="button"
              role="option"
              aria-selected={menu.active === 0}
              onClick={() => pickRow(0)}
            >
              <KeyRound size={16} strokeWidth={1.75} aria-hidden />
              <span>
                <strong>{t('passwords.useGenerated')}</strong>
                <code>{menu.generated}</code>
              </span>
            </button>
            <button
              type="button"
              className="pw-menu-again"
              title={t('passwords.another')}
              aria-label={t('passwords.another')}
              onClick={() => void regenerate()}
            >
              <RefreshCw size={14} strokeWidth={1.75} />
            </button>
          </div>
        ) : null}
        {menu.accounts.map((a, i) => (
          <div key={a.id} className={`pw-menu-row${menu.active === i + shift ? ' on' : ''}`}>
            <button
              type="button"
              role="option"
              aria-selected={menu.active === i + shift}
              onClick={() => pickRow(i + shift)}
            >
              <UserRound size={16} strokeWidth={1.75} aria-hidden />
              <span>
                <strong>{a.username || t('passwords.noUsername')}</strong>
                <em>
                  {menu.kind === 'otp'
                    ? t('passwords.fillCode')
                    : a.exact
                      ? hostOf(a.origin)
                      : t('passwords.fromSite', { host: hostOf(a.origin) })}
                </em>
              </span>
            </button>
          </div>
        ))}
      </div>
      {menu.locked ? <UnlockRow /> : null}
      <button
        type="button"
        className="pw-menu-manage"
        onClick={() => {
          closeAutofillMenu();
          setSettingsTab('passwords');
        }}
      >
        <Settings2 size={13} strokeWidth={1.75} aria-hidden /> {t('passwords.manage')}
      </button>
    </div>,
    document.body,
  );
}
