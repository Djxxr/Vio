import type { StateCreator } from 'zustand';
import type { StoreState } from './storeState';
import type { Tab } from './types';

/** Two tabs shown side by side. */
export type Split = { left: string; right: string; ratio: number };
export type SplitSide = 'left' | 'right';
type SplitState = Pick<StoreState, 'tabs' | 'activeId' | 'splits'>;

const EVEN = 50;
export const clampRatio = (n: unknown) => Math.min(80, Math.max(20, Number(n) || EVEN));

const isPage = (tab: Tab | undefined): tab is Tab =>
  Boolean(tab && !/^(?:about|djxxr):/i.test(tab.url));

/** Only pages, and never of two different sessions. */
const canPair = (a: Tab | undefined, b: Tab | undefined) =>
  isPage(a) &&
  isPage(b) &&
  a.id !== b.id &&
  (a.mode || 'normal') === (b.mode || 'normal') &&
  a.partition === b.partition;

const has = (split: Split, id: string) => split.left === id || split.right === id;
const otherOf = (split: Split, id: string) => (split.left === id ? split.right : split.left);

export const partnerOf = (splits: Split[], id: string) => {
  const split = splits.find((x) => has(x, id));
  return split ? otherOf(split, id) : null;
};

/** The pair on the screen now. While one of the two shows the start page, the active tab has the whole
 *  window for itself. */
export function shownSplit(s: SplitState): Split | null {
  const split = s.splits.find((x) => has(x, s.activeId));
  if (!split) return null;
  const tab = (id: string) => s.tabs.find((t) => t.id === id);
  return canPair(tab(split.left), tab(split.right)) ? split : null;
}

export const isShownTab = (s: SplitState, id: string) => {
  const split = s.activeId === id ? null : shownSplit(s);
  return s.activeId === id || Boolean(split && has(split, id));
};

/** The tab that `id` would stand next to: the one on the screen, or the last one used before it. */
export function splitNeighbour(s: SplitState, id: string): string | null {
  const tab = s.tabs.find((t) => t.id === id);
  const active = s.tabs.find((t) => t.id === s.activeId);
  if (canPair(tab, active)) return s.activeId;
  const split = shownSplit(s);
  if (split && has(split, id)) return otherOf(split, id);
  const rest = s.tabs.filter((t) => canPair(tab, t));
  rest.sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0));
  return rest[0]?.id ?? null;
}

/** Pairs stand next to each other in the strip, unless pins or groups keep them apart. */
function keepPairsTogether(tabs: Tab[], splits: Split[]): Tab[] {
  let out = tabs;
  for (const { left, right } of splits) {
    const a = out.findIndex((t) => t.id === left);
    const b = out.findIndex((t) => t.id === right);
    if (b === a + 1) continue;
    const [l, r] = [out[a], out[b]];
    if (Boolean(l.pinned) !== Boolean(r.pinned) || l.groupId !== r.groupId) continue;
    out = out.filter((t) => t !== r);
    out.splice(out.indexOf(l) + 1, 0, r);
  }
  return out;
}

/** What has to change after tabs were closed, moved or opened, or null. */
export function settleSplits(s: SplitState): Partial<SplitState> | null {
  if (!s.splits.length) return null;
  const ids = new Set(s.tabs.map((t) => t.id));
  const splits = s.splits.filter((x) => ids.has(x.left) && ids.has(x.right));
  let tabs = keepPairsTogether(s.tabs, splits);
  const split = shownSplit({ ...s, tabs, splits });
  // Both sides are on the screen, so none of them may sleep.
  if (split && tabs.some((t) => has(split, t.id) && t.discarded))
    tabs = tabs.map((t) => (has(split, t.id) && t.discarded ? { ...t, discarded: false } : t));
  if (tabs === s.tabs && splits.length === s.splits.length) return null;
  return { tabs, ...(splits.length === s.splits.length ? {} : { splits }) };
}

export type SplitsSlice = {
  /** Pairs of this window, saved with the session. */
  splits: Split[];
  /** Shows the tab on one side of the page; `beside` stands on the other. */
  openSplit: (id: string, side: SplitSide, beside?: string) => boolean;
  /** Both tabs stay open. */
  endSplit: (id: string) => void;
  setSplitRatio: (id: string, ratio: number) => void;
  setSplits: (splits: Split[]) => void;
};

export const createSplitsSlice: StateCreator<StoreState, [], [], SplitsSlice> = (set, get) => ({
  splits: [],

  openSplit: (id, side, beside) => {
    const s = get();
    const shown = shownSplit(s);
    // A third tab takes the place of the one on that side.
    const other =
      beside ??
      (shown && !has(shown, id)
        ? shown[side === 'left' ? 'right' : 'left']
        : splitNeighbour(s, id));
    const tab = s.tabs.find((t) => t.id === id);
    const mate = s.tabs.find((t) => t.id === other);
    if (!canPair(tab, mate)) return false;
    const split = {
      left: side === 'left' ? id : mate!.id,
      right: side === 'left' ? mate!.id : id,
      ratio: shown?.ratio ?? EVEN,
    };
    const tabs = s.tabs.filter((t) => t.id !== id);
    if (Boolean(tab!.pinned) === Boolean(mate!.pinned)) {
      const at = tabs.findIndex((t) => t.id === mate!.id) + (side === 'left' ? 0 : 1);
      tabs.splice(at, 0, { ...tab!, groupId: mate!.groupId });
    }
    set({
      tabs: tabs.length === s.tabs.length ? tabs : s.tabs,
      splits: [...s.splits.filter((x) => !has(x, id) && !has(x, mate!.id)), split],
    });
    get().setActive(id);
    return true;
  },

  endSplit: (id) => set((s) => ({ splits: s.splits.filter((x) => !has(x, id)) })),

  setSplitRatio: (id, ratio) =>
    set((s) => ({
      splits: s.splits.map((x) => (has(x, id) ? { ...x, ratio: clampRatio(ratio) } : x)),
    })),

  setSplits: (splits) => set({ splits }),
});
