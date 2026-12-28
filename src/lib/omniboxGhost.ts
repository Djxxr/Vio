// Pure address completion (no DOM): the rest of a host after what the user typed.

/** Normalize candidate to host-like string without scheme / leading www. */
export function normalizeGhostFill(fill: string): string {
  let s = String(fill || '').trim();
  s = s.replace(/^https?:\/\//i, '');
  s = s.replace(/^www\./i, '');
  // Strip trailing slash on host-only
  if (!s.includes('/') || /^[^/]+\/$/.test(s)) {
    s = s.replace(/\/$/, '');
    s = s.split(/[?#]/)[0] || '';
  }
  return s;
}

export function matchOmniboxGhost(typed: string, fill: string | null | undefined): string {
  if (!fill) return '';
  if (typed.length < 1) return '';
  if (/\s/.test(typed) || typed.startsWith('!')) return '';
  if (/^https?:\/\//i.test(typed)) return '';

  const fillNorm = normalizeGhostFill(fill);
  if (!fillNorm) return '';

  const t = typed.toLowerCase();
  const f = fillNorm.toLowerCase();
  if (!f.startsWith(t)) return '';
  if (fillNorm.length <= typed.length) return '';

  // Suffix keeps fillNorm casing from the unmatched part
  return fillNorm.slice(typed.length);
}

/** Only text typed at the end is completed; after deleting, pasting or editing in the middle it stays as is. */
export function completesAfterInput(
  inputType: string | undefined,
  caret: number,
  length: number,
): boolean {
  return caret === length && /^insert(Composition)?Text$/.test(inputType || '');
}

const TOP_SITE_HOSTS = [
  'youtube.com',
  'google.com',
  'github.com',
  'wikipedia.org',
  'reddit.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'amazon.com',
  'netflix.com',
  'discord.com',
  'stackoverflow.com',
];

export function topSiteFill(typed: string): string | null {
  const t = typed.toLowerCase();
  return (t && TOP_SITE_HOSTS.find((h) => h.startsWith(t) && h.length > t.length)) || null;
}

export function ghostNavigateUrl(typed: string, fill: string): string {
  const suffix = matchOmniboxGhost(typed, fill);
  const host = normalizeGhostFill(fill);
  const completed = suffix
    ? typed + suffix
    : host.toLowerCase() === typed.toLowerCase()
      ? host
      : typed;
  if (/^https?:\/\//i.test(completed)) return completed;
  return `https://${completed}`;
}
