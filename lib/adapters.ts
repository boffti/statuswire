// Adapters: one per way a vendor publishes its status. Each is a pure function, the vendor's raw answer in
// and events in the common shape out. It makes no requests of its own, so the same code runs in the reader,
// in a browser and in a check against a saved sample.
import { type Feed, type Item, parseFeed, readFeed, type State } from "./parse.ts";

export type Via = "feed" | "statuspage" | "betterstack";
export type Adapter = { accept: string; read(body: string): Item[] };

// Statuspage's /api/v2/summary.json: what is open and what is planned, with exact times and no guessing
// from words. It carries no finished incidents, so a vendor read this way has no history yet.
// ponytail: read /api/v2/incidents.json as well (hourly is plenty) when the database wants the past.
type Update = { status?: string; body?: string; display_at?: string; created_at?: string };
type Entry = {
  id?: string; name?: string; status?: string; shortlink?: string;
  created_at?: string; updated_at?: string; started_at?: string; scheduled_for?: string; resolved_at?: string;
  incident_updates?: Update[];
};
const words = (s = "") => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()); // "in_progress" -> "In progress"
const when = (...s: (string | undefined)[]) => new Date(s.find(Boolean) ?? 0);

export function statuspageItems(body: string): Item[] {
  const j = JSON.parse(body) as { page?: { url?: string }; incidents?: Entry[]; scheduled_maintenances?: Entry[] };
  if (!j || typeof j !== "object" || !j.page) throw new Error("Not a Statuspage summary");
  const home = (j.page.url ?? "").replace(/\/+$/, ""); // pages served by other hosts in this format leave out the short link
  const entry = (kind: "incident" | "maintenance") => (e: Entry): Item => {
    const updates = Array.isArray(e.incident_updates) ? e.incident_updates : []; // newest first
    const done = /^(resolved|completed|postmortem)$/.test(e.status ?? "");
    const upcoming = kind === "maintenance" && e.status === "scheduled";
    const state: State = done ? "ok" : kind;
    const text = (updates[0]?.body ?? "").replace(/\s+/g, " ").trim();
    return {
      title: e.name ?? "",
      link: e.shortlink ?? (home && e.id ? `${home}/incidents/${e.id}` : home),
      date: when(e.updated_at, e.created_at),
      summary: text.slice(0, 2000),
      update: text.slice(0, 2000),
      phase: words(e.status),
      state,
      kind,
      upcoming,
      start: when(kind === "maintenance" ? e.scheduled_for : e.started_at, e.created_at),
      ...(done && { end: when(e.resolved_at, e.updated_at) }),
      steps: updates.map((u) => ({ at: when(u.display_at, u.created_at), phase: words(u.status) })).reverse(),
    };
  };
  const list = (x: unknown) => (Array.isArray(x) ? (x as Entry[]) : []);
  return [...list(j.incidents).map(entry("incident")), ...list(j.scheduled_maintenances).map(entry("maintenance"))].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
}

// Better Stack's /index.json: every report on the page, finished or not, with its updates and exact times.
type Bs = { id?: string; type?: string; attributes?: Record<string, unknown>; relationships?: { status_updates?: { data?: { id?: string }[] } } };
export function betterstackItems(body: string): Item[] {
  const j = JSON.parse(body) as { data?: { attributes?: { custom_domain?: string; subdomain?: string } }; included?: Bs[] };
  if (!j?.data?.attributes || !Array.isArray(j.included)) throw new Error("Not a Better Stack status page");
  const a = j.data.attributes;
  const home = a.custom_domain ? `https://${a.custom_domain}` : a.subdomain ? `https://${a.subdomain}.betteruptime.com` : "";
  const str = (x: unknown) => (typeof x === "string" ? x : undefined);
  const updates = new Map(j.included.filter((x) => x.type === "status_update").map((x) => [x.id, x.attributes ?? {}]));
  const now = Date.now();
  return j.included
    .filter((x) => x.type === "status_report")
    .map((r): Item => {
      const at = r.attributes ?? {};
      const kind = at.report_type === "maintenance" ? "maintenance" : "incident";
      const ups = (r.relationships?.status_updates?.data ?? [])
        .flatMap((u) => (updates.has(u.id) ? [updates.get(u.id)!] : []))
        .map((u) => ({ at: when(str(u.published_at)), text: (str(u.message) ?? "").replace(/\s+/g, " ").trim() }))
        .sort((x, y) => x.at.getTime() - y.at.getTime()); // oldest first
      const start = when(str(at.starts_at), ups[0]?.at.toISOString());
      const ends = str(at.ends_at) ? new Date(str(at.ends_at)!) : undefined;
      // Finished when the page says so, or when a maintenance window's end has passed. Any other word means still open.
      const done = at.aggregate_state === "resolved" || (kind === "maintenance" && !!ends && ends.getTime() <= now);
      const upcoming = !done && start.getTime() > now;
      const last = ups.at(-1);
      const phase = done ? (kind === "maintenance" ? "Completed" : "Resolved") : upcoming ? "Scheduled" : kind === "maintenance" ? "In progress" : words(str(at.aggregate_state));
      return {
        title: str(at.title) ?? "",
        link: home && r.id ? `${home}/incident/${r.id}` : home,
        date: upcoming ? start : (last?.at ?? start),
        summary: (last?.text ?? "").slice(0, 2000),
        update: (last?.text ?? "").slice(0, 2000),
        phase,
        state: done ? "ok" : kind,
        kind,
        upcoming,
        start,
        ...(done && { end: ends ?? last?.at ?? start }),
        steps: ups.map((u) => ({ at: u.at, phase: "" })),
      };
    })
    .sort((x, y) => y.date.getTime() - x.date.getTime())
    .slice(0, 60);
}

export const ADAPTERS: Record<Via, Adapter> = {
  feed: { accept: "application/atom+xml, application/rss+xml, application/xml, text/xml, */*;q=0.1", read: (body) => readFeed(body).items },
  statuspage: { accept: "application/json, */*;q=0.1", read: statuspageItems },
  betterstack: { accept: "application/json, */*;q=0.1", read: betterstackItems },
};

// For the dashboard, which reads in a browser and wants a Feed.
export const feedReader = (via: Via = "feed") => (via === "feed" ? parseFeed : (body: string): Feed => ({ title: "", items: ADAPTERS[via].read(body) }));
