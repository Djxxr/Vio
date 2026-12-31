import { ask } from '../../lib/ask';
import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useT } from '../../i18n';
import { FieldRow, SettingsGroup, Toggle } from '../settings/SettingsControls';
import { errorOf } from './helpers';
import { ErrorNote, LiveStrength, PasswordInput } from './shared';
import type { PwStatus } from './types';

/** Create, unlock or start over: everything before the vault is open. */
export function VaultGate({
  title,
  status,
  onChange,
}: {
  title: string;
  status: PwStatus;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const [master, setMaster] = useState('');
  const [again, setAgain] = useState('');
  const [remember, setRemember] = useState(status.remember);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = !status.setup;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (creating && master !== again) return setError(t('settings.passwords.mismatch'));
    setBusy(true);
    setError('');
    const res = creating
      ? await window.shell?.passwordsSetup?.(master, remember)
      : await window.shell?.passwordsUnlock?.(master, remember);
    setBusy(false);
    const problem = errorOf(res, t('settings.passwords.statusIpcError'));
    if (problem) return setError(problem);
    setMaster('');
    setAgain('');
    await onChange();
  };

  const startOver = async () => {
    const text = t('settings.passwords.resetConfirm');
    if (!(await ask({ text, yes: t('common.create'), danger: true }))) return;
    await window.shell?.passwordsReset?.();
    setError('');
    setMaster('');
    await onChange();
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <SettingsGroup title={title} anchor="passwords">
        <p className="snote">
          {status.damaged
            ? t('settings.passwords.damaged')
            : creating
              ? t('settings.passwords.createIntro')
              : t('settings.passwords.savedAccounts', { count: status.entryCount })}
        </p>
        {status.damaged ? null : (
          <>
            <FieldRow
              label={t('settings.passwords.masterPassword')}
              desc={
                creating
                  ? t('settings.passwords.masterHint', { n: status.masterMinChars ?? 10 })
                  : undefined
              }
            >
              <div className="pw-stack">
                <PasswordInput
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  aria-label={t('settings.passwords.masterPassword')}
                  value={master}
                  onChange={(e) => setMaster(e.target.value)}
                />
                {creating ? <LiveStrength password={master} /> : null}
              </div>
            </FieldRow>
            {creating ? (
              <FieldRow label={t('settings.passwords.repeatPassword')}>
                <PasswordInput
                  autoComplete="new-password"
                  aria-label={t('settings.passwords.repeatPassword')}
                  value={again}
                  onChange={(e) => setAgain(e.target.value)}
                />
              </FieldRow>
            ) : null}
            {status.rememberAvailable ? (
              <Toggle
                label={t('settings.passwords.rememberDevice')}
                hint={t('settings.passwords.rememberHint')}
                on={remember}
                onChange={setRemember}
              />
            ) : null}
          </>
        )}
        <ErrorNote text={error} />
        <div className="pw-actions">
          {creating ? null : (
            <button type="button" className="sbtn ghost" onClick={() => void startOver()}>
              {t('settings.passwords.forgot')}
            </button>
          )}
          {status.damaged ? null : (
            <button
              type="submit"
              className="sbtn primary"
              disabled={busy || !master || (creating && !again)}
            >
              <Lock size={14} strokeWidth={1.75} aria-hidden />
              {creating ? t('settings.passwords.createVault') : t('settings.passwords.unlock')}
            </button>
          )}
        </div>
      </SettingsGroup>
    </form>
  );
}
