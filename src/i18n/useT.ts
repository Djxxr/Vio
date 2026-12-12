import { useCallback, useEffect } from 'react';
import { useStore } from '../store';
import { resolveUiLocale, setUiLocale, translate, type TParams, type UiLocale } from './core';

/** React hook — re-renders when uiLocale changes. */
export function useT() {
  const resolved: UiLocale = resolveUiLocale(useStore((s) => s.settings.uiLocale));

  useEffect(() => {
    setUiLocale(resolved);
  }, [resolved]);

  return useCallback(
    (key: string, params?: TParams) => translate(resolved, key, params),
    [resolved],
  );
}

export function useUiLocale(): UiLocale {
  return resolveUiLocale(useStore((s) => s.settings.uiLocale));
}
