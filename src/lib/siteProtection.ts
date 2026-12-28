import { useStore } from '../store';
import { adblockPageExceptions } from './adblockExceptions';

/**
 * Shield switch for one site. Main decides what "one site" is (sklep.com.pl, not com.pl) and
 * returns the list; the engine gets it before the caller reloads the page.
 */
export async function setSiteProtection(pageUrl: string, on: boolean): Promise<void> {
  const shell = window.shell;
  if (!shell || !/^https?:/i.test(pageUrl)) return;
  const host = new URL(pageUrl).hostname;
  const res = on ? await shell.privacyExceptionRemove(host) : await shell.privacyExceptionAdd(host);
  if (!Array.isArray(res?.siteExceptions)) return;
  const st = useStore.getState();
  st.patchSettings({ privacySiteExceptions: res.siteExceptions as string[] });
  await shell.adblockConfig({
    exceptions: adblockPageExceptions(useStore.getState().settings),
  });
}
