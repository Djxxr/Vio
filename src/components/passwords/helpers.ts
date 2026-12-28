import { useT } from '../../i18n';
import { toast } from '../../lib/toast';

export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '');

/** Failure text of a password call, or '' when it worked. */
export function errorOf(res: unknown, fallback: string): string {
  if (!res) return fallback;
  const r = res as { ok?: boolean; error?: string };
  return r.ok === false ? r.error || fallback : '';
}

/** Copies through the main process: kept out of the clipboard history, taken back after 30 s. */
export function useCopySecret() {
  const t = useT();
  return async (text: string) => {
    const res = await window.shell?.passwordsCopyText?.(text);
    if (res?.ok) toast(t('settings.passwords.copied'));
  };
}
