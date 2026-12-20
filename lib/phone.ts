// The phone wall: one screen, no scrolling. Services with an open incident get a card each above; the rest share a
// grid that fills what is left exactly. How much each cell says is picked from the room it has, measured, not from a
// table of counts. Kept apart from React so it can be checked.

// The ladder, richest first. A step is used while every cell gets at least its minimum size:
// tile: logo and name over how long it has been quiet in large figures, 2 to 4 columns.
// icon: the logo on a rounded chip, the name under it.
// chip: the logo chip alone, a fingertip (44px) square.
// Past that, the last cell says "+N" and opens the full list.
export type Level = "tile" | "icon" | "chip";

// Fewest and most columns, the smallest cell, and the shape each step looks best at (width / height). On a screen wider
// than a phone (wall mode or an embed in a mid-sized frame) the most columns grows to one per `span` pixels.
export const LEVELS: { level: Level; cols: [number, number]; span: number; w: number; h: number; aspect: number }[] = [
  { level: "tile", cols: [2, 4], span: 150, w: 88, h: 64, aspect: 1.4 },
  { level: "icon", cols: [4, 6], span: 100, w: 60, h: 68, aspect: 0.9 },
  { level: "chip", cols: [5, 12], span: 64, w: 44, h: 44, aspect: 1 },
];
const CHIP = LEVELS[2];
const most = (l: (typeof LEVELS)[number], w: number) => Math.max(l.cols[1], Math.floor(w / l.span));

// Cells sit edge to edge in a cols × rows grid; dividers are drawn inside the cells. A last row that is not full keeps
// its cells the same width and leaves the rest as plain background.
export type PhoneGrid = { level: Level; cols: number; rows: number; cellW: number; cellH: number; shown: number; more: number };

export function phoneGrid(w: number, h: number, n: number): PhoneGrid {
  for (const l of LEVELS) {
    let best: { cols: number; rows: number; score: number } | undefined;
    for (let cols = Math.min(l.cols[0], Math.max(1, n)); cols <= most(l, w); cols++) {
      const cw = w / cols;
      if (cw < l.w) break;
      const rows = Math.max(1, Math.ceil(n / cols));
      const ch = h / rows;
      if (ch < l.h) continue;
      const score = Math.abs(Math.log(cw / ch / l.aspect));
      if (!best || score < best.score) best = { cols, rows, score };
    }
    if (best) return { level: l.level, cols: best.cols, rows: best.rows, cellW: w / best.cols, cellH: h / best.rows, shown: n, more: 0 };
  }
  const cols = chipCols(w);
  const rows = Math.max(1, Math.floor(h / CHIP.h));
  const shown = Math.min(n, cols * rows - 1);
  return { level: "chip", cols, rows, cellW: w / cols, cellH: h / rows, shown, more: n - shown };
}

const chipCols = (w: number) => Math.min(most(CHIP, w), Math.max(1, Math.floor(w / CHIP.w)));

// How tall the grid must be to hold n cells at the smallest step. With several incidents the cards push the grid down;
// it keeps at least this much (up to half a screen) and the page scrolls instead of hiding services behind "+N".
export const chipHeight = (w: number, n: number) => Math.ceil(n / chipCols(w)) * CHIP.h;

// In wall mode and embeds nothing may scroll, so the incident cards share the height h with the grid of n quiet
// services: the grid keeps room for them all as chips (up to half of h), and the cards that do not fit in the rest
// collapse into one "+N incidents" row that opens the full list. Returns how many of k cards are shown.
// ponytail: a fixed upper bound for a card (two-line title, divider), not a measurement, so a card with a one-line
// title can leave a little room unused. Measure the cards if that room is ever missed.
export const ROW_H = 120;
export const MORE_H = 44;
export function hotRows(h: number, w: number, n: number, k: number): number {
  const room = h - (n ? Math.min(chipHeight(w, n), Math.floor(h / 2)) : 0);
  return k * ROW_H <= room ? k : Math.max(0, Math.floor((room - MORE_H) / ROW_H));
}

// The header's one line on a phone. Like the desktop line, it never says all quiet while a feed could not be read.
export function phoneSummary({ total, down, maint, unread }: { total: number; down: number; maint: number; unread: number }): string {
  if (down) return `${down} of ${total} reporting ${down === 1 ? "an incident" : "incidents"}`;
  if (unread) return `${total - unread} of ${total} normal · ${unread} unread`;
  return `None of ${total} reporting incidents${maint ? ` · ${maint} in maintenance` : ""}`;
}

// The quiet grid's order: anything that wants a look (maintenance, a long-running incident, a failed read) first, then by name.
export const quietOrder = <T extends { name: string }>(list: T[], loud: (x: T) => boolean) =>
  list.toSorted((a, b) => Number(loud(b)) - Number(loud(a)) || a.name.localeCompare(b.name));
