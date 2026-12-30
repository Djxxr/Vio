/** Host key for per-site zoom persistence (http/https only). */
export function hostFromPageUrl(url: string): string | null {
  try {
    if (!/^https?:\/\//i.test(url)) return null;
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** The zoom of pages that have none of their own; no host can be named like this. */
export const EVERY_SITE = '*';

export function zoomFactorForHost(factors: Record<string, number>, host: string | null): number {
  const v = (host && factors[host]) || factors[EVERY_SITE];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(5, Math.max(0.25, v)) : 1;
}
