import { useEffect } from 'react';
import { t } from '../../i18n/core';
import { toast } from '../../lib/toast';
import { getWindowMode } from '../../lib/windowBoot';
import { useStore } from '../../store';
import { createOpenSites } from './openSites';

/** Tells which of the sites "forgotten after closing" are open. Does nothing when there are none. */
export function useForgetSites() {
  useEffect(() => {
    if (getWindowMode() !== 'normal') return;
    let told = '[]';
    let timer = 0;
    const pages = createOpenSites();
    const look = () => {
      const { settings, tabs, sessionReady } = useStore.getState();
      const sites = settings.forgetSites;
      if (!sessionReady || (!sites.length && told === '[]')) return;
      window.clearTimeout(timer);
      const { open, next } = pages.look(sites, tabs);
      if (Number.isFinite(next)) timer = window.setTimeout(look, next + 1000);
      const text = JSON.stringify(open);
      if (text === told) return;
      told = text;
      void window.shell?.forgetReport?.(open);
    };
    look();
    const off = useStore.subscribe((s, p) => {
      if (
        s.tabs !== p.tabs ||
        s.settings.forgetSites !== p.settings.forgetSites ||
        s.sessionReady !== p.sessionReady
      )
        look();
    });
    const offSoon = window.shell?.onForgetSoon?.((site) =>
      toast(t('forget.soon', { site }), {
        id: `forget-${site}`,
        duration: 7000,
        action: { label: t('forget.undo'), run: () => void window.shell?.forgetKeep?.(site) },
      }),
    );
    return () => {
      window.clearTimeout(timer);
      off();
      offSoon?.();
    };
  }, []);
}

/** From now on, or no longer. */
export function setForgetSite(site: string, on: boolean) {
  const { settings, patchSettings } = useStore.getState();
  const rest = settings.forgetSites.filter((s) => s !== site);
  // First out of the list of the open ones: switching it off must not count as closing.
  if (!on) void window.shell?.forgetKeep?.(site);
  patchSettings({ forgetSites: on ? [...rest, site].sort() : rest });
}
