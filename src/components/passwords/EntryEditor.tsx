import { ask } from '../../lib/ask';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { useT } from '../../i18n';
import { useStore } from '../../store';
import { Input } from '../ui';
import { errorOf, hostOf, useCopySecret } from './helpers';
import { ConfirmMaster, ErrorNote, LiveStrength, PasswordInput } from './shared';

const EMPTY = { origin: '', username: '', password: '', totpSecret: '', note: '' };
type Fields = typeof EMPTY;
type Details = {
  hasTotp: boolean;
  updatedAt: number;
  history: { password: string; until: number }[];
};

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="pw-edit-field">
      <span>
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
      {children}
    </label>
  );
}

function OneTimeCode({ id }: { id: string }) {
  const t = useT();
  const copy = useCopySecret();
  const [now, setNow] = useState<{ code: string; remaining: number; period: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const res = await window.shell?.passwordsTotp?.(id);
      if (alive) setNow(res && 'code' in res ? res : null);
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [id]);
  if (!now) return null;
  const half = Math.ceil(now.code.length / 2);
  return (
    <div className="pw-edit-field">
      <span>{t('settings.passwords.totpCode')}</span>
      <div className="pw-code">
        <code>{`${now.code.slice(0, half)} ${now.code.slice(half)}`}</code>
        <progress
          max={now.period}
          value={now.remaining}
          aria-label={t('settings.passwords.totpRefresh', { s: now.remaining })}
        />
        <button
          type="button"
          className="pw-icon"
          title={t('common.copy')}
          aria-label={t('common.copy')}
          onClick={() => void copy(now.code)}
        >
          <Copy size={15} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export function EntryEditor({
  id,
  onDone,
  onCancel,
}: {
  id: string | null;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const t = useT();
  const copy = useCopySecret();
  const generator = useStore((s) => s.settings.passwordsGenerator);
  const locale = useStore((s) => s.settings.uiLocale);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [details, setDetails] = useState<Details | null>(null);
  const [needsMaster, setNeedsMaster] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const e = await window.shell?.passwordsGet?.(id);
    if (!e || !('password' in e)) {
      setNeedsMaster(e?.code === 'REAUTH');
      setError(e?.code === 'REAUTH' ? '' : errorOf(e, t('settings.passwords.statusIpcError')));
      return;
    }
    setNeedsMaster(false);
    setFields({
      origin: e.origin,
      username: e.username,
      password: e.password,
      totpSecret: e.totpSecret,
      note: e.note,
    });
    setDetails({ hasTotp: e.hasTotp, updatedAt: e.updatedAt, history: e.history || [] });
  }, [id, t]);
  useEffect(() => void load(), [load]);

  const set = (key: keyof Fields) => (e: { target: { value: string } }) =>
    setFields((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = id
      ? await window.shell?.passwordsUpdate?.(id, fields)
      : await window.shell?.passwordsAdd?.(fields);
    setBusy(false);
    const problem = errorOf(res, t('settings.passwords.addFailed'));
    if (problem) setError(problem);
    else await onDone();
  };

  const remove = async () => {
    if (!id) return;
    const text = t('settings.passwords.removeConfirm');
    if (!(await ask({ text, yes: t('common.delete'), danger: true }))) return;
    await window.shell?.passwordsRemove?.(id);
    await onDone();
  };

  const generate = async () => {
    const res = await window.shell?.passwordsGenerate?.(generator);
    if (res?.password) setFields((f) => ({ ...f, password: res.password }));
  };

  if (needsMaster) return <ConfirmMaster onDone={() => void load()} />;
  if (id && !details) return <ErrorNote text={error} />;
  const day = (at: number) =>
    new Date(at).toLocaleDateString(locale === 'auto' ? undefined : locale);

  return (
    <form className="pw-edit" onSubmit={(e) => void save(e)}>
      <Field label={t('settings.passwords.origin')}>
        <Input
          autoFocus={!id}
          value={fields.origin}
          spellCheck={false}
          placeholder="https://example.com"
          onChange={set('origin')}
        />
      </Field>
      <Field label={t('settings.passwords.username')}>
        <Input
          value={fields.username}
          autoComplete="off"
          spellCheck={false}
          onChange={set('username')}
        />
      </Field>
      <div className="pw-edit-field">
        <span>
          {t('settings.passwords.password')}
          {details ? (
            <small>{t('settings.passwords.changedOn', { date: day(details.updatedAt) })}</small>
          ) : null}
        </span>
        <div className="pw-stack">
          <PasswordInput
            aria-label={t('settings.passwords.password')}
            autoComplete="new-password"
            value={fields.password}
            onChange={set('password')}
          >
            <button
              type="button"
              className="pw-icon"
              title={t('settings.passwords.generate')}
              aria-label={t('settings.passwords.generate')}
              onClick={() => void generate()}
            >
              <KeyRound size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="pw-icon"
              title={t('settings.passwords.copyPassword')}
              aria-label={t('settings.passwords.copyPassword')}
              disabled={!fields.password}
              onClick={() => void copy(fields.password)}
            >
              <Copy size={15} strokeWidth={1.75} />
            </button>
          </PasswordInput>
          <LiveStrength
            password={fields.password}
            hints={[...hostOf(fields.origin).split('.'), fields.username]}
          />
        </div>
      </div>
      {id && details?.hasTotp ? <OneTimeCode id={id} /> : null}
      <Field
        label={t('settings.passwords.totpOptional')}
        hint={t('settings.passwords.totpSecretHint')}
      >
        <PasswordInput
          aria-label={t('settings.passwords.totpOptional')}
          value={fields.totpSecret}
          onChange={set('totpSecret')}
        />
      </Field>
      <Field label={t('settings.passwords.note')}>
        <textarea rows={2} value={fields.note} onChange={set('note')} />
      </Field>
      {details?.history.length ? (
        <details className="pw-history">
          <summary>{t('settings.passwords.oldPasswords', { n: details.history.length })}</summary>
          {details.history.map((h) => (
            <div key={h.until}>
              <code>{h.password}</code>
              <small>{t('settings.passwords.usedUntil', { date: day(h.until) })}</small>
            </div>
          ))}
        </details>
      ) : null}
      <ErrorNote text={error} />
      <div className="pw-actions">
        {id ? (
          <button type="button" className="sbtn danger-text" onClick={() => void remove()}>
            <Trash2 size={14} strokeWidth={1.75} aria-hidden /> {t('common.delete')}
          </button>
        ) : null}
        <button type="button" className="sbtn" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="sbtn primary" disabled={busy}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
