import { useEffect, useState } from 'react';

export type UpdateState = {
  status: string;
  version?: string;
  percent?: number;
  skipped?: boolean;
  flatpak?: boolean;
  error?: string;
};

export function useUpdate(): UpdateState {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  useEffect(() => {
    const apply = (p: UpdatePayload) =>
      setState({
        status: p.status,
        version: p.info?.version,
        percent: p.info?.percent,
        skipped: p.skipped,
        flatpak: p.flatpak,
        error: p.error,
      });
    const off = window.shell?.onUpdateStatus?.(apply);
    void window.shell?.updateStatus?.().then((p) => p && apply(p));
    return () => off?.();
  }, []);
  return state;
}
