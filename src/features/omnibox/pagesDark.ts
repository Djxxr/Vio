import { useSyncExternalStore } from 'react';

const query = window.matchMedia('(prefers-color-scheme: dark)');

function subscribe(fn: () => void) {
  query.addEventListener('change', fn);
  return () => query.removeEventListener('change', fn);
}

/** Pages are asked for their dark look. The window itself gets the same answer as they do. */
export const usePagesDark = () => useSyncExternalStore(subscribe, () => query.matches);

/** Of a web page only, '' for the rest. */
export function hostnameOf(url = '') {
  try {
    return /^https?:/i.test(url) ? new URL(url).hostname : '';
  } catch {
    return '';
  }
}
