// The hosted reader publishes every vendor's state in one small file, once a minute, and each vendor's last 30 days in
// a file of its own. The wall paints from the first, then each service's own page fills in the history. For a page
// this browser cannot read, the reader's 30 days stand in.
import { currentState, type Feed, type Item, type Kind, type State } from "./parse.ts";

// Where the snapshot lives. Off unless NEXT_PUBLIC_FEEDS_URL is set at build time: a build that sets nothing
// contacts nobody but the vendors on the wall.
export const LIVE = process.env.NEXT_PUBLIC_FEEDS_URL ?? "";
const FRESH_MS = 5 * 60_000; // the reader writes every minute; older than this and it has stopped, so it is not used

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
  if (snap?.v !== 1 || !(Math.abs(now - new Date(snap.at).getTime()) < FRESH_MS)) return {};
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

// Never throws: without the snapshot the wall works as it did before.
export async function loadSeeds(): Promise<Record<string, Feed>> {
  if (!LIVE) return {};
  try {
    const res = await fetch(`${LIVE}/v1/current.json`, { signal: AbortSignal.timeout(4000) });
    return res.ok ? seeds(await res.json(), Date.now()) : {};
  } catch {
    return {};
  }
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
  if (body?.v !== 1 || !(Math.abs(now - new Date(body.at).getTime()) < FRESH_MS) || !Array.isArray(body.incidents)) return null;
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
