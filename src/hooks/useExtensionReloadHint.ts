import { useEffect, useRef } from 'react';
import { t } from '../i18n/core';
import { toast } from '../lib/toast';

type View = { getURL?: () => string; reload: () => void } | null | undefined;

/** An extension turned on now does not reach the page that is already open: offer to reload it. */
export function useExtensionReloadHint(currentView: () => View) {
  const view = useRef(currentView);
  useEffect(() => {
    view.current = currentView;
  });
  useEffect(
    () =>
      window.shell?.onExtensionsChanged?.((added) => {
        const page = view.current();
        if (!added || !/^https?:/.test(page?.getURL?.() ?? '')) return;
        toast(t('internal.extReloadPage', { name: added }), {
          id: 'ext-reload',
          duration: 10000,
          action: { label: t('chrome.reload'), run: () => view.current()?.reload() },
        });
      }),
    [],
  );
}
