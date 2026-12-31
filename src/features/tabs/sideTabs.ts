/** Widths of the column with tabs. Between `narrow` and `min` there is nothing useful to show. */
export const SIDE_TABS = {
  narrow: 50,
  min: 140,
  usual: 220,
  max: 420,
  fit(width: number) {
    if (!Number.isFinite(width)) return this.usual;
    if (width < (this.narrow + this.min) / 2) return this.narrow;
    return Math.round(Math.min(this.max, Math.max(this.min, width)));
  },
};
