import { useT } from '../../i18n';
import { toast } from '../../lib/toast';

export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '');

export function errorOf(res: unknown, fallback: string): string {
  if (!res) return fallback;
  const r = res as { ok?: boolean; error?: string };
  return r.ok === false ? r.error || fallback : '';
}

export function useCopySecret() {
  const t = useT();
  return async (text: string) => {
    const res = await window.shell?.passwordsCopyText?.(text);
    if (res?.ok) toast(t('settings.passwords.copied'));
  };
}
