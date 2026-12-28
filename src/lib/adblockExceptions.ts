import type { Settings } from '../store/types';

export function adblockPageExceptions(
  s: Pick<Settings, 'adblockExceptions' | 'privacySiteExceptions'>,
): string[] {
  return [...new Set([...(s.adblockExceptions || []), ...(s.privacySiteExceptions || [])])];
}
