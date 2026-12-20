// What the wall says in one line, and how many services get a full tile. Kept apart from React so it can be checked.

const list = (names: string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;

export type Verdict = { total: number; down: { name: string; for?: string }[]; maint: string[]; unread: number };

// What the vendors' own status pages say, in one line. It reports, it does not judge: a vendor can post late or not
// at all, and an open incident may have nothing to do with the problem in front of you. Never claims a feed is
// fine while it could not be read.
export function verdict({ total, down, maint, unread }: Verdict): string {
  const blind = unread ? ` · ${unread} could not be read` : "";
  if (down.length === 1) return `${down[0].name} is reporting an incident${down[0].for ? `, open ${down[0].for}` : ""}${blind}`;
  if (down.length) return `${list(down.map((d) => d.name))} are reporting incidents${blind}`;
  if (maint.length) return `No reported incidents. ${list(maint)} ${maint.length === 1 ? "reports" : "report"} planned maintenance under way${blind}`;
  if (unread) return `${total - unread} reporting normal status${blind}`;
  return `No reported incidents across ${total} ${total === 1 ? "service" : "services"}`;
}

export const TILE_MIN = { w: 260, h: 170 };
export const CHIP = { w: 176, h: 36 };

// How many of n services get a full tile in a w×h area; the rest become one-line chips below.
// Everything stays a tile while tiles are still readable, so a short list looks the same as before.
export function tilesThatFit(n: number, w: number, h: number): number {
  const fits = (t: number, hh: number) => Math.floor(w / TILE_MIN.w) * Math.floor(hh / TILE_MIN.h) >= t;
  if (!w || !h || fits(n, h)) return n;
  const perRow = Math.max(1, Math.floor(w / CHIP.w));
  for (let t = n - 1; t > 0; t--) if (fits(t, h - Math.ceil((n - t) / perRow) * CHIP.h)) return t;
  return 0;
}

// Whether wall mode's desktop layout holds n quiet services and k incident cards in a w×h screen (after scaling) with
// nothing cut off: every quiet service at least a chip, every card at least this big. Incident cards take the top 42%
// when there are quiet services too. When it does not hold, wall mode and embeds use the phone layout, which always fits.
// ponytail: CARD_MIN is read off the cards by eye, not measured; a card a little smaller may still have fitted.
export const CARD_MIN = { w: 260, h: 200 };
export function desktopFits(w: number, h: number, n: number, k: number): boolean {
  if (w < 1024) return false; // below this the desktop layout stacks and scrolls
  if (k && (w / k < CARD_MIN.w || (n ? h * 0.42 : h) < CARD_MIN.h)) return false;
  return Math.ceil(n / Math.max(1, Math.floor(w / CHIP.w))) * CHIP.h <= Math.floor(k ? h * 0.58 : h);
}

// Which incidents opened or closed between two readings. Keys are "<source id>|<incident>".
// An incident only counts as resolved if its feed was read this time: a failed read is not good news.
export function incidentChanges<T>(prev: Map<string, T>, cur: Map<string, T>, readable: Set<string>) {
  return {
    opened: [...cur].filter(([k]) => !prev.has(k)).map(([, v]) => v),
    resolved: [...prev].filter(([k]) => !cur.has(k) && readable.has(k.split("|")[0])).map(([, v]) => v),
  };
}

// What happened while nobody was looking: incidents that opened or closed after `since`, newest first.
// One that opened and closed in that time is listed once, as resolved.
type Timed = { item: { kind: string; state: string; upcoming: boolean; start: Date; end?: Date } };
export function missed<T extends Timed>(all: T[], since: number) {
  const out: (T & { what: "opened" | "resolved"; at: Date })[] = [];
  for (const x of all) {
    const i = x.item;
    if (i.kind !== "incident" || i.upcoming) continue;
    if (i.state === "ok") {
      if (i.end && i.end.getTime() > since) out.push({ ...x, what: "resolved", at: i.end });
    } else if (i.start.getTime() > since) out.push({ ...x, what: "opened", at: i.start });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

// How long a service has been quiet, in the largest whole unit that fits: minutes under an hour, hours under a day.
// ponytail: under a minute still says "1 minute"; the wall's clock only moves every 15 seconds anyway
export function quietFor(ms: number): [number, string] {
  const [size, unit] = ms < 3_600_000 ? ([60_000, "minute"] as const) : ms < 86_400_000 ? ([3_600_000, "hour"] as const) : ([86_400_000, "day"] as const);
  const n = Math.max(1, Math.floor(ms / size));
  return [n, n === 1 ? unit : `${unit}s`];
}

export const JUST_RESOLVED_MS = 60 * 60_000; // how long a closed incident stays on its card before the card goes back to quiet

// A service whose latest incident closed within the hour, with nothing else open: when it closed and how long it ran.
// Counts from the incident's end, else from its Resolved update. With neither there is no honest time, so no answer.
type Event = { kind: string; state: string; upcoming: boolean; start: Date; end?: Date; steps: { at: Date; phase: string }[] };
export function justResolved<T extends Event>(items: T[], now: number): { item: T; ago: number; took?: number } | undefined {
  const past = items.filter((i) => !i.upcoming);
  if (past.some((i) => i.state !== "ok")) return undefined;
  const item = past.find((i) => i.kind === "incident");
  const at = item && (item.end ?? item.steps.findLast((s) => /resolv/i.test(s.phase))?.at)?.getTime();
  if (!item || at === undefined) return undefined;
  const ago = Math.max(0, now - at);
  if (ago >= JUST_RESOLVED_MS) return undefined;
  const took = at - item.start.getTime();
  return { item, ago, took: took > 60_000 ? took : undefined };
}

// An incident the vendor has left open for longer than this is "long-running": still shown, but quietly. It does not
// take a big red card, is not named in the header line and is not counted with the open incidents.
export const LONG_RUNNING_MS = 3 * 86_400_000;

type Open = { kind: string; state: string; upcoming: boolean; start: Date };
export const isLongRunning = (i: Open, now: number) =>
  i.state === "incident" && i.kind !== "maintenance" && !i.upcoming && now - i.start.getTime() > LONG_RUNNING_MS;

// One service's open incidents, split into fresh ones (the wall's red cards) and long-running ones.
export function openIncidents<T extends Open>(items: T[], now: number) {
  const open = items.filter((i) => !i.upcoming && i.state === "incident");
  return { fresh: open.filter((i) => !isLongRunning(i, now)), long: open.filter((i) => isLongRunning(i, now)) };
}

// How a service's card reads: a fresh incident wins, then a long-running one, then maintenance under way.
export function wallState(items: Open[], now: number): "incident" | "long" | "maintenance" | "ok" {
  const { fresh, long } = openIncidents(items, now);
  if (fresh.length) return "incident";
  if (long.length) return "long";
  return items.some((i) => !i.upcoming && i.state === "maintenance") ? "maintenance" : "ok";
}

// Everything open across the wall, with long-running incidents set apart. `open` is what the header line, the open
// count and the red cards are built from; `long` gets its own quiet group in the side panel.
export function openAcross<T extends { item: Open }>(all: T[], now: number) {
  const open = all.filter(({ item }) => item.state !== "ok" && !item.upcoming);
  return { open: open.filter(({ item }) => !isLongRunning(item, now)), long: open.filter(({ item }) => isLongRunning(item, now)) };
}

// The wall in the person's own order. Ids they have not placed (newly added) keep their place at the end.
export function inOrder<T extends { id: string }>(list: T[], order: string[] = []) {
  const at = new Map(order.map((id, i) => [id, i]));
  return list.toSorted((a, b) => (at.get(a.id) ?? order.length) - (at.get(b.id) ?? order.length));
}

// The wall's order as it is shown. `shown` is some of `all`, perhaps rearranged for display; each takes one of the
// places those ids hold in `all`, and the rest stay put. Moves start from this, so a first drag keeps what was on screen.
export function inSlots(all: string[], shown: string[]) {
  const set = new Set(shown);
  let i = 0;
  return all.map((id) => (set.has(id) ? shown[i++] : id));
}

// Who gets a full tile when only `keep` fit: anything not quiet first, then whoever comes first. The list keeps its
// own order within the tiles and within the rest, so an arranged wall still reads in the order it was arranged.
export function fullFirst<T>(list: T[], keep: number, quiet: (x: T) => number): T[] {
  const top = new Set(list.toSorted((a, b) => quiet(a) - quiet(b)).slice(0, keep));
  return [...list.filter((x) => top.has(x)), ...list.filter((x) => !top.has(x))];
}

// Move one id to sit where another is now, shifting the ones between. `ids` is the whole wall as it stands.
export function moved(ids: string[], id: string, onto: string) {
  const from = ids.indexOf(id);
  const to = ids.indexOf(onto);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}
