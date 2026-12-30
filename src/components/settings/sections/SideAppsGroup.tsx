import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useT } from '../../../i18n';
import { useStore } from '../../../store';
import { sideAppFrom } from '../../../lib/sideAppAddress';
import { SideAppIcon } from '../../SideAppIcon';
import { Input } from '../../ui/Input';
import { SettingsGroup } from '../SettingsControls';

const POPULAR: [string, string][] = [
  ['WhatsApp', 'https://web.whatsapp.com/'],
  ['Messenger', 'https://www.messenger.com/'],
  ['Discord', 'https://discord.com/app'],
  ['Telegram', 'https://web.telegram.org/'],
  ['Spotify', 'https://open.spotify.com/'],
  ['Gmail', 'https://mail.google.com/mail/u/0/#inbox'],
  ['Claude', 'https://claude.ai/'],
  ['ChatGPT', 'https://chatgpt.com/'],
  ['Gemini', 'https://gemini.google.com/app'],
];

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export function SideAppsGroup() {
  const t = useT();
  const sideApps = useStore((s) => s.sideApps);
  const addSideApp = useStore((s) => s.addSideApp);
  const removeSideApp = useStore((s) => s.removeSideApp);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [wrong, setWrong] = useState(false);

  const have = new Set(sideApps.map((a) => hostOf(a.url)));
  const popular = POPULAR.filter(([, url]) => !have.has(hostOf(url))).slice(0, 6);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const app = sideAppFrom(address, name);
    setWrong(!app);
    if (!app) return;
    addSideApp(app);
    setName('');
    setAddress('');
  };

  return (
    <SettingsGroup title={t('settings.sidebar.sideApps')} anchor="sidebar">
      {popular.length ? (
        <div className="look-chips">
          {popular.map(([label, url]) => (
            <button
              key={url}
              type="button"
              className="look-btn"
              aria-label={`${t('common.add')} ${label}`}
              onClick={() => addSideApp({ label, url })}
            >
              <Plus size={14} strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="slist">
        {sideApps.map((app) => (
          <div key={app.id} className="slist-row">
            <span className="look-app-icon">
              <SideAppIcon app={app} />
            </span>
            <div className="slist-meta">
              <span className="slist-name">{app.label}</span>
              <span className="slist-url truncate">{hostOf(app.url)}</span>
            </div>
            <button
              type="button"
              className="icon-btn sm"
              onClick={() => removeSideApp(app.id)}
              aria-label={`${t('common.remove')} ${app.label}`}
            >
              <Trash2 size={14} strokeWidth={1.75} />
            </button>
          </div>
        ))}
      </div>
      <form className="sform look-add" onSubmit={add}>
        <Input
          placeholder={t('look.appAddress')}
          aria-label={t('look.appAddress')}
          aria-invalid={wrong}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setWrong(false);
          }}
        />
        <Input
          placeholder={t('look.appName')}
          aria-label={t('look.appName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="sbtn primary" disabled={!address.trim()}>
          {t('common.add')}
        </button>
        {wrong ? (
          <p className="look-wrong" role="alert">
            {t('look.appWrong')}
          </p>
        ) : null}
      </form>
    </SettingsGroup>
  );
}
