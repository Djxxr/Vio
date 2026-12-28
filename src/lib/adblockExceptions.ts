import type { Settings } from '../store/types';

/**
 * Pages where the adblocker is off: the user's adblock exceptions plus the pages whose Shield
 * was switched off (that switch stands for the whole protection, ads included).
 */
export function adblockPageExceptions(
  s: Pick<Settings, 'adblockExceptions' | 'privacySiteExceptions'>,
): string[] {
  return [...new Set([...(s.adblockExceptions || []), ...(s.privacySiteExceptions || [])])];
}
