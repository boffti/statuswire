// The hosted reader publishes every vendor's state in one small file, once a minute. The wall paints from it first,
// then each service's own page fills in the history, and it stands in for a page this browser could not read.
import { currentState, type Feed, type Item, type Kind, type State } from "./parse.ts";

// Where the snapshot lives. Self-hosting the reader: set NEXT_PUBLIC_FEEDS_URL to yours, or to "" to do without one.
export const LIVE = process.env.NEXT_PUBLIC_FEEDS_URL ?? "https://statuswire-feeds.boffti.workers.dev";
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
  if (snap?.v !== 1 || !(now - new Date(snap.at).getTime() < FRESH_MS)) return {};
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
