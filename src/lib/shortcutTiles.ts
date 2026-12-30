import type { Shortcut } from '../store/types';

export type ShortcutTile = { key: string; group?: string; items: Shortcut[] };

/** Shortcuts of one group make one tile, in the place of the first of them. */
export function tilesOf(shortcuts: Shortcut[]): ShortcutTile[] {
  const tiles: ShortcutTile[] = [];
  const groups = new Map<string, ShortcutTile>();
  for (const s of shortcuts) {
    const known = s.group && groups.get(s.group);
    if (known) {
      known.items.push(s);
      continue;
    }
    const tile: ShortcutTile = s.group
      ? { key: `group:${s.group}`, group: s.group, items: [s] }
      : { key: s.id, items: [s] };
    if (s.group) groups.set(s.group, tile);
    tiles.push(tile);
  }
  return tiles;
}

/** The shortcuts after a tile was dropped in the place of another one. */
export function moveTile(shortcuts: Shortcut[], from: string, to: string): Shortcut[] {
  const tiles = tilesOf(shortcuts);
  const a = tiles.findIndex((x) => x.key === from);
  const b = tiles.findIndex((x) => x.key === to);
  if (a < 0 || b < 0 || a === b) return shortcuts;
  tiles.splice(b, 0, ...tiles.splice(a, 1));
  return tiles.flatMap((x) => x.items);
}
