import changelog from '../../../CHANGELOG.md?raw';

export type Release = { version: string; notes: { title: string; text: string }[] };

const parts = (v: string) => v.split('.').map(Number);
export function isNewer(a: string, b: string) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** What came after `since`, up to `version`. Without `since` only that one version. */
export function releases(version: string, since: string, locale: string, md = changelog) {
  const out: Release[] = [];
  for (const block of md.replace(/\r/g, '').split(/^## /m).slice(1)) {
    const v = block.split('\n', 1)[0].trim();
    if (!/^\d+\.\d+\.\d+$/.test(v) || isNewer(v, version)) continue;
    if (since ? !isNewer(v, since) : v !== version) continue;
    const lang = locale.startsWith('pl') ? 'PL' : 'EN';
    const list = block.split(/^### /m).find((x) => x.startsWith(`${lang}\n`)) ?? '';
    const notes = [...list.matchAll(/^- (.+)$/gm)].map(([, line]) => {
      const at = line.indexOf(': ');
      if (at < 0 || at > 60) return { title: '', text: line };
      const text = line.slice(at + 2);
      return { title: line.slice(0, at), text: text[0].toUpperCase() + text.slice(1) };
    });
    if (notes.length) out.push({ version: v, notes });
  }
  return out.slice(0, 5);
}
