import { Bot, CalendarDays, HardDrive, Mail, Sparkles, type LucideIcon } from 'lucide-react';

/** Plain signs for the built-in shortcuts, for when the site's own icon cannot be loaded. */
const GLYPHS: Record<string, LucideIcon> = {
  'calendar.google.com': CalendarDays,
  'gemini.google.com': Sparkles,
  'mail.google.com': Mail,
  'drive.google.com': HardDrive,
  'chatgpt.com': Bot,
};

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Stands in for a missing site icon: a sign, or the first letter of the name. */
export function SiteGlyph({ url, label, size }: { url: string; label: string; size: number }) {
  const Glyph = GLYPHS[hostOf(url)];
  if (Glyph) return <Glyph size={size} strokeWidth={1.6} aria-hidden />;
  return <>{(label.trim() || hostOf(url) || '?').charAt(0).toLocaleUpperCase()}</>;
}
