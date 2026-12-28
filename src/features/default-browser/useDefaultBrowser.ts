import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { toast } from '../../lib/toast';

/** null until Vio knows, and where it cannot be the default browser (flatpak, dev build). */
export function useDefaultBrowser() {
  const t = useT();
  const [isDefault, setIsDefault] = useState<boolean | null>(null);

  const check = useCallback(async () => {
    const res = await window.shell?.defaultBrowserStatus?.();
    setIsDefault(res?.supported ? res.isDefault : null);
  }, []);

  useEffect(() => {
    void check();
    // Back from the Windows settings.
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [check]);

  const makeDefault = useCallback(async () => {
    const res = await window.shell?.defaultBrowserSet?.();
    if (!res?.ok) toast(t('defaultBrowser.failed'));
    else if (res.opened) toast(t('defaultBrowser.windowsHint'), { duration: 12000 });
    else toast(t('defaultBrowser.done'));
    await check();
  }, [check, t]);

  return { isDefault, makeDefault };
}
