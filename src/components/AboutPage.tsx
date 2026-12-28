import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Page } from './pages/PageParts';
import { CHROME_SHORTCUTS } from '../lib/shortcutsRegistry';
import { toast } from '../lib/toast';

type AppInfo = {
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  package?: string;
  v8?: string;
  userData?: string;
};

const NAMES: Record<string, string> = { win32: 'Windows', linux: 'Linux' };
const platformOf = (info: AppInfo) =>
  [NAMES[info.platform] || info.platform, info.package].filter(Boolean).join(', ');

export function AboutDetails() {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void window.shell?.appInfo?.().then((r) => {
      if (r && typeof r === 'object') setInfo(r as AppInfo);
    });
  }, []);

  const lines = info
    ? [
        `Vio ${info.appVersion}`,
        `Electron ${info.electron}`,
        `Chromium ${info.chrome}`,
        `Node ${info.node}`,
        info.v8 ? `V8 ${info.v8}` : null,
        `Platform ${platformOf(info)}`,
        info.userData ? t('internal.aboutProfileLine', { path: info.userData }) : null,
      ].filter(Boolean)
    : [];

  const copy = async () => {
    await navigator.clipboard.writeText(lines.join('\n'));
    toast(t('common.copied'), { id: 'copied' });
  };

  const facts: [string, string | undefined][] = [
    [t('internal.aboutAppVersion'), info?.appVersion],
    ['Chromium', info?.chrome],
    ['Electron', info?.electron],
    ['Node', info?.node],
    ['V8', info?.v8],
    [t('internal.aboutPlatform'), info ? platformOf(info) : undefined],
    [t('internal.aboutProfile'), info?.userData],
  ];

  return (
    <div className="abt">
      <div className="abt-tools">
        <button type="button" className="pg-btn" onClick={() => void copy()}>
          {t('internal.copyVersion')}
        </button>
        <button
          type="button"
          className="pg-btn"
          onClick={() => void window.shell?.openUserData?.()}
        >
          {t('internal.openProfile')}
        </button>
        <button
          type="button"
          className="pg-btn"
          onClick={() => void window.shell?.openLogsFolder?.()}
        >
          {t('internal.openLogs')}
        </button>
      </div>
      <dl className="abt-facts">
        {facts.map(([name, value]) =>
          value ? (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <h2>{t('internal.shortcuts')}</h2>
      <ul className="abt-keys">
        {CHROME_SHORTCUTS.map((s) => (
          <li key={s.id}>
            <span>
              {s.id.startsWith('tab-')
                ? t('shortcutNames.tab', { n: s.id.slice(4) })
                : t(`shortcutNames.${s.id}`)}
            </span>
            <kbd>{s.accelerator}</kbd>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AboutPage() {
  const t = useT();
  return (
    <Page title={t('internal.about')}>
      <AboutDetails />
    </Page>
  );
}
