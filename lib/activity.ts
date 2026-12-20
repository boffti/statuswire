// The activity page's log: every incident and maintenance from the services on one wall, in three groups, filtered.
// Pure, so lib/activity.check.ts can check it; app/activity reads the feeds and draws the result.
import type { Source } from "./feeds.ts";
import type { Item } from "./parse.ts";

export type Kind = "all" | "incident" | "maintenance";
// `vendor`: a service id, or "all". `days`: how far back Past reaches; open and upcoming events are always shown.
export type Filters = { vendor: string; kind: Kind; days: number };
export type Entry = { source: Source; item: Item };
export type Log = { open: Entry[]; upcoming: Entry[]; past: Entry[] };

export const ALL: Filters = { vendor: "all", kind: "all", days: 30 };
const DAY_MS = 86_400_000;

// A notice is not maintenance, so it counts with incidents.
export const isMaintenance = (i: Item) => i.kind === "maintenance" || i.state === "maintenance";
// When a past event finished, or failing that when it was last dated.
const ended = (i: Item) => (i.end ?? i.date).getTime();

export function activity(sources: Source[], feeds: Record<string, Item[]>, f: Filters, now: number): Log {
  const all = sources
    .filter((s) => f.vendor === "all" || s.id === f.vendor)
    .flatMap((source) => (feeds[source.id] ?? []).map((item) => ({ source, item })))
    .filter(({ item }) => f.kind === "all" || (f.kind === "maintenance") === isMaintenance(item));
  const since = now - f.days * DAY_MS;
  return {
    open: all.filter((e) => !e.item.upcoming && e.item.state !== "ok").sort((a, b) => b.item.start.getTime() - a.item.start.getTime()),
    // A planned event's `date` is when it is due; its `start` can be when it was announced (as on the wall's cards).
    upcoming: all.filter((e) => e.item.upcoming).sort((a, b) => a.item.date.getTime() - b.item.date.getTime()),
    past: all.filter((e) => !e.item.upcoming && e.item.state === "ok" && ended(e.item) >= since).sort((a, b) => ended(b.item) - ended(a.item)),
  };
}

// ---------- the swimlanes above the log ----------
const HOUR_MS = 3_600_000;

// Where an event sits on a lane: incidents from start to end, open ones up to now; planned work from when it is due.
// ponytail: planned work with no end is drawn two hours long, as on the wall's lanes.
export function span(i: Item, now: number): { from: number; to: number } {
  if (i.upcoming) {
    const from = i.date.getTime();
    return { from, to: Math.max(i.end?.getTime() ?? 0, from + 2 * HOUR_MS) };
  }
  const from = i.start.getTime();
  return { from, to: Math.max(from, i.end?.getTime() ?? (i.state === "ok" ? i.date.getTime() : now)) };
}

// The lanes' time range: the chosen period with now near the right edge, and past it only as far as the planned work
// that is shown, up to a quarter of the period.
export function view(days: number, upcoming: Entry[], now: number) {
  const period = days * DAY_MS;
  const last = Math.max(now, ...upcoming.map((e) => span(e.item, now).to));
  return { from: now - period, to: now + Math.min(period / 4, Math.max(period / 50, last - now + period / 50)) };
}

// Past entries under the UTC day they finished on, newest day first (entries arrive sorted, newest first).
export function byDay(past: Entry[]): [number, Entry[]][] {
  const out = new Map<number, Entry[]>();
  for (const e of past) {
    const d = Math.floor(ended(e.item) / DAY_MS) * DAY_MS;
    out.set(d, [...(out.get(d) ?? []), e]);
  }
  return [...out];
}
