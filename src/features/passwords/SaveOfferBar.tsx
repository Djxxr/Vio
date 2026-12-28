import { useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';
import type { SaveOffer } from '../../lib/saveOffer';

/** "Save this password?" under the address bar. The user name can be corrected before saving. */
export function SaveOfferBar({ offer, onDone }: { offer: SaveOffer; onDone: () => void }) {
  const t = useT();
  const [username, setUsername] = useState(offer.username);
  const [locked, setLocked] = useState(offer.locked);
  const [master, setMaster] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    if (locked) {
      const res = await window.shell?.passwordsUnlock?.(master);
      setMaster('');
      if (!res?.ok) {
        setBusy(false);
        setError(res?.error || t('passwords.unlockFailed'));
        return;
      }
      setLocked(false);
    }
    const saved = await window.shell?.passwordsConfirmSave?.(offer.token, { username });
    setBusy(false);
    if (!saved || saved.ok === false) {
      setError(saved?.error || t('settings.passwords.addFailed'));
      return;
    }
    toast(t('passwords.saved'));
    onDone();
  };

  const dismiss = () => {
    void window.shell?.passwordsDismissSave?.(offer.token);
    onDone();
  };

  return (
    <form
      className="pw-save-bar"
      aria-label={t('dialogs.savePassword')}
      onSubmit={(e) => void save(e)}
    >
      <KeyRound size={15} strokeWidth={1.75} aria-hidden />
      <span className="pw-save-text">
        {offer.mode === 'update' ? t('passwords.updateFor') : t('passwords.saveFor')}{' '}
        <strong>{offer.origin.replace(/^https:\/\//, '')}</strong>
      </span>
      {locked ? (
        <input
          type="password"
          autoComplete="off"
          value={master}
          aria-label={t('settings.passwords.masterPassword')}
          placeholder={t('settings.passwords.masterPassword')}
          onChange={(e) => setMaster(e.target.value)}
        />
      ) : (
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={username}
          aria-label={t('settings.passwords.username')}
          placeholder={t('settings.passwords.username')}
          onChange={(e) => setUsername(e.target.value)}
        />
      )}
      <div className="pw-save-actions">
        <button type="submit" className="sbtn primary" disabled={busy || (locked && !master)}>
          {locked ? t('passwords.unlockAndSave') : t('dialogs.savePasswordSave')}
        </button>
        <button type="button" className="sbtn ghost" onClick={dismiss}>
          {t('dialogs.savePasswordNotNow')}
        </button>
        {locked || offer.mode === 'update' ? null : (
          <button
            type="button"
            className="sbtn ghost"
            onClick={() => {
              void window.shell?.passwordsNeverAdd?.(offer.origin);
              dismiss();
            }}
          >
            {t('dialogs.savePasswordNever')}
          </button>
        )}
      </div>
      {error ? (
        <span className="pw-save-error" role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}
