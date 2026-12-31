// The hosted reader publishes every vendor's state in one small file, once a minute, and each vendor's last 30 days in
// a file of its own. The wall paints from the first, then each service's own page fills in the history. For a page
// this browser cannot read, the reader's 30 days stand in.
import type { Graph } from "./graph.ts";
import { currentState, type Feed, type Item, type Kind, type State } from "./parse.ts";

// Where the snapshot lives, off unless one of two things is set; with neither, the wall contacts nobody but its vendors.
// NEXT_PUBLIC_FEEDS_URL, at build time: a feed service at an address of its own, which browsers read directly.
// FEEDS_URL, when the server starts: the wall's own server passes /feeds on to it (app/feeds), and the page is told so by
// data-feeds on <html> (app/layout.tsx). In a browser it is a full address, so a copied badge works anywhere.
// One expression, so that a build with the address fixed keeps none of the rest.
export const LIVE: string =
  process.env.NEXT_PUBLIC_FEEDS_URL ||
  (process.env.NEXT_PUBLIC_NO_RELAY
    ? ""
    : typeof document === "undefined"
      ? process.env.FEEDS_URL
        ? "/feeds"
        : ""
      : document.documentElement?.dataset.feeds
        ? location.origin + document.documentElement.dataset.feeds
        : "");
// The reader writes when something changes, and otherwise every 5 minutes. This must be well over that: a browser or a
// proxy may keep the file 30 seconds, and the wall reads it every 2 minutes and judges its age in between. Older than
// this and the reader has stopped, so it is not used.
const FRESH_MS = 10 * 60_000;
const fresh = (at: string | number, now: number) => Math.abs(now - new Date(at).getTime()) < FRESH_MS;

type Event = { title: string; link: string; kind: Kind; phase: string; at: string };
type Vendor = { state: State; open?: Event[]; planned?: Event[]; last?: Event; unread?: string };
export type Snapshot = { v: number; at: string; vendors: Record<string, Vendor> };

const item = (e: Event, state: State, upcoming = false): Item => {
  const at = new Date(e.at);
  return { title: e.title, link: e.link, date: at, summary: "", update: "", phase: e.phase, state, kind: e.kind, upcoming, start: at, end: state === "ok" && !upcoming ? at : undefined, steps: [] };
};

// One feed per vendor the reader could read just now. A stale snapshot, or a vendor the reader is blind to, gives
// nothing: the wall then waits for its own reading instead of showing a state nobody has checked.
export function seeds(snap: Snapshot, now: number): Record<string, Feed> {
  if (snap?.v !== 1 || !fresh(snap.at, now)) return {};
  const out: Record<string, Feed> = {};
  for (const [id, v] of Object.entries(snap.vendors)) {
    if (v.unread) continue;
    const open = (v.open ?? []).map((e) => item(e, e.kind === "maintenance" ? "maintenance" : "incident"));
    // An event carries its kind, not whether the vendor counts it as an incident. Where the reader calls the vendor
    // worse than any event's kind says (a notice filed as maintenance), believe the reader.
    if (v.state === "incident" && open.length && !open.some((i) => i.state === "incident")) open[0].state = "incident";
    const feed = { title: "", items: [...open, ...(v.planned ?? []).map((e) => item(e, "ok", true)), ...(v.last ? [item(v.last, "ok")] : [])] };
    // Anything that still disagrees with the reader's own verdict is left out rather than painted wrong.
    if (currentState(feed) === v.state) out[id] = feed;
  }
  return out;
}

// Never throws: without the snapshot the wall works as it did before. `at` is when the reader wrote the snapshot,
// kept even when it is too old to use, so the wall can say how old; absent when there is no snapshot to be read.
export async function loadSeeds(): Promise<{ feeds: Record<string, Feed>; at?: number }> {
  if (!LIVE) return { feeds: {} };
  try {
    const res = await fetch(`${LIVE}/v1/current.json`, { signal: AbortSignal.timeout(4000) });
    const snap: Snapshot | null = res.ok ? await res.json() : null;
    const at = snap?.v === 1 ? new Date(snap.at).getTime() : NaN;
    return isNaN(at) ? { feeds: {} } : { feeds: seeds(snap!, Date.now()), at };
  } catch {
    return { feeds: {} };
  }
}

// The feed service's dependency map: for each provider, the catalogue vendors that list it, in their own words.
export type Link = { vendor: string; source: "list" | "prose"; url: string; checked: string; says: string };
// The whole map in one request, so the address names no vendor. Never throws: null when there is no feed service or it
// cannot be read, and the wall then leaves out the "your services" line.
export async function loadDependencies(): Promise<Record<string, Link[]> | null> {
  if (!LIVE) return null;
  try {
    const res = await fetch(`${LIVE}/v1/dependencies.json`, { signal: AbortSignal.timeout(4000) });
    const body = res.ok ? await res.json() : null;
    return body?.v === 1 && body.providers ? body.providers : null;
  } catch {
    return null;
  }
}

// The vendor graph (/v1/graph.json): the same links for every catalogue vendor any profile names, for the map page.
// One request for the whole graph. Throws, so the page can say why it has nothing to draw.
export async function loadGraph(): Promise<Graph> {
  const res = await fetch(`${LIVE}/v1/graph.json`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`The feed service answered ${res.status}`);
  const body = await res.json();
  if (body?.v !== 1 || !body.providers) throw new Error("The feed service sent a graph this page cannot read");
  return body;
}

// What the wall says about its own freshness. It speaks only when something is off, and never shows a time that
// does not come from something actually read.
// `at`: when the snapshot last read was written; null when it could not be read. `read`: when a check last read anything.
export type Freshness =
  | { kind: "live"; at?: number; read?: number } // `at` absent: no feed service, the wall reads each page itself
  | { kind: "delayed"; at: number }
  | { kind: "unreachable" }
  | { kind: "offline"; read?: number };
export function freshness({ online, feed, at, read, now }: { online: boolean; feed: boolean; at?: number | null; read?: number; now: number }): Freshness {
  if (!online) return { kind: "offline", read };
  if (!feed || at === undefined) return { kind: "live", read };
  if (at === null) return { kind: "unreachable" };
  return fresh(at, now) ? { kind: "live", at } : { kind: "delayed", at };
}

type Past = Event & { state: State; start: string; end?: string; upcoming?: boolean; updates?: { at: string; phase: string; text?: string }[] };
const past = (e: Past): Item => {
  const said = e.updates?.findLast((u) => u.text)?.text ?? "";
  return { title: e.title, link: e.link, date: new Date(e.at), summary: said, update: said, phase: e.phase, state: e.state, kind: e.kind, upcoming: !!e.upcoming, start: new Date(e.start), end: e.end ? new Date(e.end) : undefined, steps: (e.updates ?? []).map((u) => ({ at: new Date(u.at), phase: u.phase })) };
};

// One vendor's 30 days as the reader holds them, newest first. Only when it agrees with `seed`, the reader's own
// fresh verdict on that vendor. The file's `at` is when the answer was built, not when the vendor was last read, so
// agreement with the fresh snapshot is the real guard: a stale file, a vendor the reader could not read, or one that
// says something else gives nothing rather than a guess.
export function history(body: { v: number; at: string; state: State; unread?: string; incidents: Past[] }, seed: Feed, now: number): Feed | null {
  if (body?.v !== 1 || !fresh(body.at, now) || !Array.isArray(body.incidents)) return null;
  if (body.unread || body.state !== currentState(seed)) return null;
  const feed = { title: "", items: body.incidents.map(past).sort((a, b) => b.date.getTime() - a.date.getTime()) };
  return currentState(feed) === currentState(seed) ? feed : null;
}

// Never throws, and asks only about a vendor the snapshot just vouched for (so never about a pasted feed).
export async function loadHistory(id: string, seed: Feed | undefined): Promise<Feed | null> {
  if (!LIVE || !seed) return null;
  try {
    const res = await fetch(`${LIVE}/v1/vendors/${encodeURIComponent(id)}.json`, { signal: AbortSignal.timeout(4000) });
    return res.ok ? history(await res.json(), seed, Date.now()) : null;
  } catch {
    return null;
  }
}
