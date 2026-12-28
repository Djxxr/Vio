import { useEffect, useState } from 'react';

export type AppInfo = Awaited<ReturnType<NonNullable<Window['shell']>['appInfo']>>;

let cached: Promise<AppInfo | null> | null = null;

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    let alive = true;
    cached ??= Promise.resolve(window.shell?.appInfo?.() ?? null).catch(() => null);
    void cached.then((v) => {
      if (alive) setInfo(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  return info;
}

/** Developer-only UI (git sync, memory readouts): unpackaged builds only. */
export function useIsDevBuild(): boolean {
  return useAppInfo()?.packaged === false;
}
