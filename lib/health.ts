// Component health from Statuspage-style status pages (/api/v2/summary.json), read on demand from the browser.
// Pages that don't publish it, or don't allow cross-origin reads, simply have no health.
import { fingerprint } from "./wall-link.ts";

export type PartStatus = "ok" | "degraded" | "partial outage" | "outage" | "maintenance";
// A group carries how many of its children are affected (`hit` of `of`).
export type Part = { name: string; status: PartStatus; hit?: number; of?: number; kids?: { name: string; status: PartStatus }[] };
// An open incident or planned maintenance, with the parts the vendor says it touches (as pin keys).
export type PartEvent = { id: string; parts: string[] };
// `total`, `affected` and `maint` count the smallest parts (a group's children, not the group).
export type Health = { parts: Part[]; bad: Part[]; total: number; affected: number; maint: number; events: PartEvent[]; resolve?: Resolve };
// How long past incidents at this vendor took, from its own incident list: the median, over `n` resolved incidents.
export type Resolve = { usual: number; n: number };

// A pin names a top-level part ("API") or one child of a group ("Europe / Frankfurt, Germany - (FRA)").
export const pinKey = (group: string | undefined, name: string) => (group ? `${group} / ${name}` : name);

const STATUS: Record<string, PartStatus> = {
  operational: "ok",
  degraded_performance: "degraded",
  partial_outage: "partial outage",
  major_outage: "outage",
  under_maintenance: "maintenance",
};

type Raw = { id?: unknown; name?: unknown; status?: unknown; group?: unknown; group_id?: unknown; position?: unknown };
const st = (c: Raw) => STATUS[String(c.status)] ?? "ok";

// Top-level entries only: a group stands in for its children, so Cloudflare is ~10 parts, not ~480 data centres.
export function parseHealth(json: unknown): Health | null {
  const raw = (json as { components?: Raw[] } | null)?.components;
  if (!Array.isArray(raw)) return null;
  const list = raw.filter((c) => typeof c.name === "string" && !/^visit /i.test(c.name));
  const leaves = list.filter((c) => !c.group);
  const parts = list
    .filter((c) => !c.group_id)
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
    .map((c): Part => {
      const kids = c.group ? list.filter((k) => k.group_id === c.id) : [];
      const hit = kids.filter((k) => st(k) !== "ok" && st(k) !== "maintenance").length;
      return {
        name: (c.name as string).trim(),
        status: st(c),
        ...(kids.length && { hit, of: kids.length, kids: kids.map((k) => ({ name: (k.name as string).trim(), status: st(k) })) }),
      };
    });
  if (!parts.length) return null;
  const keyOf = (c: Raw) => pinKey((list.find((g) => g.id === c.group_id)?.name as string | undefined)?.trim(), String(c.name).trim());
  const d = json as { incidents?: unknown; scheduled_maintenances?: unknown };
  const events = [d.incidents, d.scheduled_maintenances]
    .flatMap((x) => (Array.isArray(x) ? (x as { id?: unknown; components?: Raw[] }[]) : []))
    .filter((e) => typeof e.id === "string")
    .map((e) => ({ id: e.id as string, parts: (Array.isArray(e.components) ? e.components : []).map(keyOf) }));
  return {
    events,
    parts,
    bad: parts.filter((p) => p.status !== "ok"),
    total: leaves.length,
    affected: leaves.filter((c) => st(c) !== "ok" && st(c) !== "maintenance").length,
    maint: leaves.filter((c) => st(c) === "maintenance").length,
  };
}

const RANK: PartStatus[] = ["ok", "maintenance", "degraded", "partial outage", "outage"];
const pinnedIn = (pins: Set<string>, group: string, kid: string) => pins.has(group) || pins.has(pinKey(group, kid));

// The same health, counting only the parts someone pinned. No pins, or pins that no longer match anything
// (the vendor renamed its parts), give the full picture back: showing nothing would read as "all fine".
export function pinHealth(h: Health, pinList: string[] = []): Health {
  if (!pinList.length) return h;
  const pins = new Set(pinList);
  const parts = h.parts.flatMap((p): Part[] => {
    if (!p.kids) return pins.has(p.name) ? [p] : [];
    const kids = p.kids.filter((k) => pinnedIn(pins, p.name, k.name));
    if (!kids.length) return [];
    const status = pins.has(p.name) ? p.status : kids.map((k) => k.status).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0];
    return [{ ...p, kids, status, hit: kids.filter((k) => k.status !== "ok" && k.status !== "maintenance").length, of: kids.length }];
  });
  if (!parts.length) return h;
  const leaves = parts.flatMap((p) => p.kids ?? [p]);
  return {
    ...h,
    parts,
    bad: parts.filter((p) => p.status !== "ok"),
    total: leaves.length,
    affected: leaves.filter((l) => l.status !== "ok" && l.status !== "maintenance").length,
    maint: leaves.filter((l) => l.status === "maintenance").length,
  };
}

// The parts a shared link chose, as pins: every part this vendor has now whose fingerprint is in the link. Two parts that
// share one both count, and no match gives no pins, so the whole vendor shows.
export const pinsFrom = (h: Health, prints: number[]): string[] =>
  h.parts.flatMap((p) => [p.name, ...(p.kids ?? []).map((k) => pinKey(p.name, k.name))]).filter((k) => prints.includes(fingerprint(k)));

// Is this open or planned event only about parts nobody pinned? `link` is the feed item's link, which carries the event id.
// Anything we can't place (no match, or the vendor listed no parts) counts as relevant: never hide what we can't judge.
export function offPin(h: Health | null | undefined, pinList: string[] = [], link: string): boolean {
  if (!h || !pinList.length || pinHealth(h, pinList) === h) return false;
  const ev = h.events.find((e) => link.includes(e.id));
  if (!ev?.parts.length) return false;
  const pins = new Set(pinList);
  // Relevant if a named part is pinned, its group is pinned, or the event names a group with a pinned child.
  return !ev.parts.some((k) => pins.has(k) || pins.has(k.split(" / ")[0]) || pinList.some((p) => p.startsWith(`${k} / `)));
}

// A feed as the wall shows it when someone chose parts: open or planned events the vendor ties only to other parts are
// left out. The wall's tiles and the walls page's cards both use this, so a card never shows what the wall hides.
export function pinFeed<F extends { items: { state: string; upcoming?: boolean; link: string }[] }>(feed: F, h: Health | null | undefined, pinList: string[] = []): F {
  if (!h || !pinList.length || pinHealth(h, pinList) === h) return feed;
  return { ...feed, items: feed.items.filter((i) => !((i.state !== "ok" || i.upcoming) && offPin(h, pinList, i.link))) };
}

// Statuspage feeds live at /history.rss or /history.atom; the summary sits beside them.
export function healthUrl(feedUrl: string): string | null {
  try {
    const u = new URL(feedUrl);
    return /^\/history\.(rss|atom)$/.test(u.pathname) ? `${u.origin}/api/v2/summary.json` : null;
  } catch {
    return null;
  }
}

// Statuspage lists its last 50 incidents with exact start and resolve times at /api/v2/incidents.json.
// The median, not the mean: one week-long incident would otherwise swamp forty short ones.
export function resolveTimes(json: unknown): Resolve | undefined {
  const list = (json as { incidents?: { started_at?: string; created_at?: string; resolved_at?: string }[] } | null)?.incidents;
  if (!Array.isArray(list)) return undefined;
  const d = list
    .map((i) => Date.parse(i.resolved_at ?? "") - Date.parse(i.started_at ?? i.created_at ?? ""))
    .filter((ms) => ms > 60_000) // skips unresolved, back-dated and posted-already-resolved incidents
    .sort((a, b) => a - b);
  return d.length >= 3 ? { usual: d[d.length >> 1], n: d.length } : undefined;
}

// Past incidents change slowly: ask once an hour per vendor, not on every refresh.
const past = new Map<string, { at: number; value?: Resolve }>();
async function loadResolve(origin: string): Promise<Resolve | undefined> {
  const hit = past.get(origin);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.value;
  let value = hit?.value; // a failed refresh keeps the last good answer
  try {
    const res = await fetch(`${origin}/api/v2/incidents.json`);
    if (res.ok) value = resolveTimes(await res.json());
  } catch {}
  past.set(origin, { at: Date.now(), value });
  return value;
}

const none = new Set<string>(); // don't keep asking pages that have no summary
// `page` is given when the catalogue has already verified that this status page publishes a summary.
export async function loadHealth(feedUrl: string, page?: string): Promise<Health | null> {
  const url = page ? `${new URL(page).origin}/api/v2/summary.json` : healthUrl(feedUrl);
  if (!url || none.has(url)) return null;
  try {
    const [res, resolve] = await Promise.all([fetch(url, { cache: "no-store" }), loadResolve(new URL(url).origin)]);
    const health = res.ok ? parseHealth(await res.json()) : null;
    if (!health) none.add(url);
    return health && { ...health, resolve };
  } catch {
    none.add(url); // ponytail: a CORS block and a network blip look the same; a reload retries
    return null;
  }
}
