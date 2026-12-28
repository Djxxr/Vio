import {
  useEffect,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useT } from '../../i18n';
import { faviconImgFallback, resolveFavicon } from '../../lib/favicon';
import { Input } from '../ui';
import { errorOf } from './helpers';

export function PasswordInput({
  children,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { children?: ReactNode }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const label = shown ? t('settings.passwords.hide') : t('settings.passwords.show');
  return (
    <div className="pw-field">
      <Input
        autoComplete="off"
        spellCheck={false}
        {...props}
        type={shown ? 'text' : 'password'}
        className="pw-mono"
      />
      <button
        type="button"
        className="pw-icon"
        title={label}
        aria-label={label}
        onClick={() => setShown((v) => !v)}
      >
        {shown ? <EyeOff size={15} strokeWidth={1.75} /> : <Eye size={15} strokeWidth={1.75} />}
      </button>
      {children}
    </div>
  );
}

export function StrengthMeter({ score, label }: { score: number; label: string }) {
  return (
    <div className="pw-meter" data-score={score}>
      <span aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={n <= score ? 'on' : ''} />
        ))}
      </span>
      <em>{label}</em>
    </div>
  );
}

/** Strength of a password while it is typed. `hints`: words that must not help (site, user name). */
export function LiveStrength({ password, hints }: { password: string; hints?: string[] }) {
  const [res, setRes] = useState<{ score: number; label: string } | null>(null);
  const hintKey = (hints || []).join('\n');
  useEffect(() => {
    if (!password) return setRes(null);
    let alive = true;
    const id = window.setTimeout(() => {
      void window.shell
        ?.passwordsStrength?.(password, hintKey.split('\n').filter(Boolean))
        .then((r) => {
          if (alive && r && 'score' in r) setRes(r);
        });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [password, hintKey]);
  return res ? <StrengthMeter {...res} /> : null;
}

/** Shown before passwords can be seen when the vault was opened by the remembered key. */
export function ConfirmMaster({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [master, setMaster] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !master) return;
    setBusy(true);
    const res = await window.shell?.passwordsConfirmMaster?.(master);
    setBusy(false);
    setMaster('');
    const problem = errorOf(res, t('settings.passwords.statusIpcError'));
    if (problem) setError(problem);
    else onDone();
  };
  return (
    <form className="pw-confirm" onSubmit={(e) => void submit(e)}>
      <p>{t('settings.passwords.confirmToSee')}</p>
      <div className="pw-line">
        <PasswordInput
          autoFocus
          value={master}
          aria-label={t('settings.passwords.masterPassword')}
          placeholder={t('settings.passwords.masterPassword')}
          onChange={(e) => setMaster(e.target.value)}
        />
        <button type="submit" className="sbtn primary" disabled={busy || !master}>
          {t('settings.passwords.confirm')}
        </button>
      </div>
      <ErrorNote text={error} />
    </form>
  );
}

export function ErrorNote({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="pw-error" role="alert">
      {text}
    </p>
  );
}

export function SiteIcon({ origin }: { origin: string }) {
  return (
    <img
      src={resolveFavicon(origin)}
      alt=""
      width={18}
      height={18}
      onError={(ev) => faviconImgFallback(ev, origin)}
    />
  );
}
