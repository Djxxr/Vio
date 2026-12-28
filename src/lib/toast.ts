export type ToastCloseReason = 'action' | 'timeout' | 'dismiss';

export type ToastOptions = {
  action?: { label: string; run: () => void };
  duration?: number;
  id?: string;
  onClose?: (reason: ToastCloseReason) => void;
};

export type ToastItem = ToastOptions & { id: string; text: string; rev: number };

const MAX = 3;
const DEFAULT_MS = 3000;

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function emit(next: ToastItem[]) {
  items = next;
  for (const l of listeners) l();
}

export function toast(text: string, opts: ToastOptions = {}): string {
  seq += 1;
  const item: ToastItem = {
    ...opts,
    id: opts.id ?? `toast-${seq}`,
    text,
    rev: seq,
    duration: opts.duration ?? DEFAULT_MS,
  };
  const at = items.findIndex((x) => x.id === item.id);
  if (at >= 0) {
    emit(items.map((x, i) => (i === at ? item : x)));
  } else {
    const next = [...items, item];
    const pushedOut = next.splice(0, Math.max(0, next.length - MAX));
    emit(next);
    for (const old of pushedOut) old.onClose?.('dismiss');
  }
  return item.id;
}

export function dismissToast(id: string, reason: ToastCloseReason = 'dismiss'): void {
  const item = items.find((x) => x.id === id);
  if (!item) return;
  emit(items.filter((x) => x !== item));
  item.onClose?.(reason);
}

export function getToasts(): ToastItem[] {
  return items;
}

export function subscribeToasts(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
