import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';
import { Switch } from '../../components/ui/Switch';
import { setForgetSite } from './useForgetSites';

/** In the panel of the shield. A private or Tor window forgets everything anyway. */
export function ForgetSwitch({ pageUrl }: { pageUrl: string }) {
  const t = useT();
  const [site, setSite] = useState('');
  const on = useStore((s) => s.settings.forgetSites.includes(site));

  useEffect(() => {
    let here = true;
    setSite('');
    void window.shell?.siteName?.(pageUrl).then((name) => here && setSite(name || ''));
    return () => {
      here = false;
    };
  }, [pageUrl]);

  if (!site || getWindowMode() !== 'normal') return null;
  return (
    <label className="shield-toggle shield-forget">
      <Switch on={on} onChange={(v) => setForgetSite(site, v)} aria-label={t('forget.label')} />
      <span>
        {t('forget.label')}
        <em>{t('forget.hint', { site })}</em>
      </span>
    </label>
  );
}
