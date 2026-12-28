export function homeBgCssUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith('data:')) return null;
  if (pathOrUrl.startsWith('vio-bg:')) return pathOrUrl;
  // Vio's own copy is found by its name: the folder of the profile may have moved.
  const own = /^file:.*\/home-bg\/([^/]+)$/.exec(pathOrUrl);
  if (own) return `vio-bg://home/${own[1]}`;
  if (pathOrUrl.startsWith('file:')) return pathOrUrl;
  const normalized = pathOrUrl.replace(/\\/g, '/');
  const base = normalized.split('/').pop() || '';
  if (!base || base === '.' || base === '..') return null;
  return `vio-bg://home/${encodeURIComponent(base)}`;
}
