// What the landing page reads: the hosted feed service, and nothing else of ours.
// The wall's tiles want the dashboard's own Feed shape, so each service's history is turned into that here.
import type { Result } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { loadHealth } from "@/lib/health";
import { LIVE } from "@/lib/live";
import type { Item, Kind, State } from "@/lib/parse";

type Event = { title: string; link: string; kind: Kind; phase: string; at: string };
export type Now = { state: State; open?: Event[]; planned?: Event[]; last?: Event; unread?: string };
export type Snapshot = { v: number; at: string; vendors: Record<string, Now> };
type Listed = { id: string; name: string; category: string; page: string; domain?: string };
export type Past = Event & { id: string; state: State; start: string; end?: string; upcoming?: boolean; updates?: { at: string; phase: string; text?: string }[] };

const get = async <T,>(path: string): Promise<T> => {
  const res = await fetch(`${LIVE}/v1/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
};

// Every service the feed reads, as the dashboard's Source. The catalogue adds what the feed list leaves out (the feed address).
// `read` is the snapshot's own answer as curl would get it (status, size, when), for the page's curl example.
const known = new Map(POPULAR.map((s) => [s.id, s]));
export type Read = { status: number; bytes: number; at: number };
export async function loadAll(): Promise<{ sources: Source[]; now: Snapshot; read: Read }> {
  const current = fetch(`${LIVE}/v1/current.json`).then(async (res) => {
    if (!res.ok) throw new Error(`current.json: ${res.status}`);
    const text = await res.text();
    return { now: JSON.parse(text) as Snapshot, read: { status: res.status, bytes: new Blob([text]).size, at: Date.now() } };
  });
  const [list, { now, read }] = await Promise.all([get<{ vendors: Listed[] }>("vendors.json"), current]);
  const sources = list.vendors.map((v) => known.get(v.id) ?? { ...v, url: "" });
  return { sources, now, read };
}

// One read shared by every section that only needs the snapshot. The feed answers are fresh for 30 seconds.
// `again` reads it now anyway (the R key).
let shared: { at: number; p: ReturnType<typeof loadAll> } | undefined;
export function snapshot(again = false) {
  if (again || !shared || Date.now() - shared.at > 30_000) shared = { at: Date.now(), p: loadAll() };
  shared.p.catch(() => (shared = undefined));
  return shared.p;
}

// One service's last 30 days, from the feed only.
export const loadPast = async (id: string) => (await get<{ incidents: Past[] }>(`vendors/${id}.json`)).incidents;
export async function loadHistory(id: string): Promise<Item[]> {
  return (await loadPast(id)).map(toItem).sort((a, b) => b.date.getTime() - a.date.getTime());
}

const toItem = (e: Past): Item => {
  const said = e.updates?.findLast((u) => u.text)?.text ?? "";
  return {
    title: e.title,
    link: e.link,
    date: new Date(e.at),
    summary: said,
    update: said,
    phase: e.phase,
    state: e.state,
    kind: e.kind,
    upcoming: !!e.upcoming,
    start: new Date(e.start),
    end: e.end ? new Date(e.end) : undefined,
    steps: (e.updates ?? []).map((u) => ({ at: new Date(u.at), phase: u.phase })),
  };
};

// One service's last 30 days, plus its component summary where the vendor publishes one (read from the vendor, as the wall does).
// A service the feed could not read is shown as unread, never as fine.
export async function loadOne(s: Source, now: Now | undefined): Promise<Result> {
  if (!now || now.unread) return { loading: false, error: now?.unread ?? "Not read" };
  try {
    const [items, health] = await Promise.all([loadHistory(s.id), s.url ? loadHealth(s.url, s.health ? s.page : undefined) : Promise.resolve(null)]);
    return { loading: false, feed: { title: s.name, items }, health };
  } catch {
    return { loading: false, error: "The feed could not be read just now" };
  }
}
