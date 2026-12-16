export type State = "ok" | "incident" | "maintenance";
export type Kind = "incident" | "maintenance" | "notice";
export type Item = {
  title: string;
  link: string;
  date: Date;
  summary: string; // whole description, plain text
  update: string; // newest update only, without its timestamp/status prefix
  phase: string; // newest status word as written, e.g. "Investigating"
  state: State; // is it still open?
  kind: Kind; // what sort of event it is, open or not
  upcoming: boolean;
  start: Date; // when it began, as best the feed tells
  end?: Date; // when it was resolved; undefined while open
  steps: { at: Date; phase: string }[]; // every stamped update, oldest first (Statuspage only)
};
export type Feed = { title: string; items: Item[] };

const STALE_MS = 3 * 24 * 3600 * 1000; // an "open" incident older than this is assumed finished

// Status pages have no shared status field, so read the first state word in the text.
// Statuspage: "<strong>Resolved</strong> - …", incident.io: "Status: Identified", Google: "RESOLVED: …".
// ponytail: keyword heuristic; add per-provider adapters (e.g. Statuspage JSON) when it misreads.
const WORD = /\b(resolved|completed|postmortem|scheduled|in progress|maintenance|investigating|identified|monitoring|verifying|update|degraded|outage|disruption)\b/i;

// A title that *starts* with a state ("RESOLVED: …") wins; otherwise the update text, then the title.
export function classify(title: string, summary: string): State | "scheduled" {
  const lead = /^\s*\[?(resolved|update|completed)\b/i.exec(title);
  const m = (lead ?? WORD.exec(summary) ?? WORD.exec(title))?.[1].toLowerCase();
  if (!m || m === "resolved" || m === "completed" || m === "postmortem") return "ok";
  if (m === "scheduled") return "scheduled"; // announced, not started
  if (m === "in progress" || m === "maintenance") return "maintenance";
  return "incident";
}

export function stripHtml(html: string): string {
  // Tags become spaces so "UTC</small><strong>Resolved" doesn't read as "UTCResolved".
  const doc = new DOMParser().parseFromString(html.replace(/<[^>]+>/g, " "), "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

// Statuspage stacks updates newest first: "Dec 13, 21:00 UTC Resolved - text Dec 13, 19:47 UTC Update - …".
// incident.io starts with "Status: Identified …". Keep only the newest update.
// Pages stamp in whatever zone their owner picked: "21:00 UTC", "20:51 CET", "10:26 PST".
const STAMP = /[A-Z][a-z]{2} ?\d{1,2} ?, ?\d{1,2}:\d{2} [A-Z]{2,5}/;
export function splitUpdate(summary: string): { update: string; phase: string } {
  const anyZone = STAMP.source;
  const sp = new RegExp(`^${anyZone}\\s+([A-Za-z][A-Za-z ]{1,20}?)\\s+-\\s+`).exec(summary);
  if (sp) {
    const rest = summary.slice(sp[0].length);
    const next = new RegExp(anyZone).exec(rest);
    return { phase: sp[1], update: (next ? rest.slice(0, next.index) : rest).trim() };
  }
  const io = /^Status:\s*([A-Za-z ]+?)\s+(?=[A-Z])/.exec(summary);
  if (io) return { phase: io[1], update: summary.slice(io[0].length).replace(/\s*Affected components.*$/, "").trim() };
  return { phase: "", update: summary };
}

// Hours ahead of UTC for abbreviations that mean one thing. CST (US or China) and IST (India, Ireland or Israel) are left out on purpose.
const ZONES: Record<string, number> = {
  UTC: 0, GMT: 0, WET: 0, BST: 1, CET: 1, WEST: 1, CEST: 2, EET: 2, EEST: 3, MSK: 3, JST: 9, KST: 9, AEST: 10, AEDT: 11, NZST: 12, NZDT: 13,
  EDT: -4, EST: -5, CDT: -5, MDT: -6, MST: -7, PDT: -7, PST: -8, AKDT: -8, AKST: -9, HST: -10,
};

// How far a page's stamps run ahead of UTC, in ms. `newest` is the latest stamp read as if it were UTC.
// Known abbreviation first. Otherwise use the feed itself: an item's date is its latest update with a real
// offset, so the gap between the two, when it is a whole number of quarter hours, is the zone.
export function zoneOffset(zone: string, newest: Date, date: Date): number | undefined {
  if (zone in ZONES) return ZONES[zone] * 3_600_000;
  const Q = 900_000;
  const off = Math.round((newest.getTime() - date.getTime()) / Q) * Q;
  const lag = date.getTime() - (newest.getTime() - off); // stamps drop the seconds, so the date trails by under a minute
  return lag >= 0 && lag < 60_000 && Math.abs(off) <= 14 * 3_600_000 ? off : undefined;
}

// All of Statuspage's stamped updates, as real instants. Stamps have no year, so take it from the item date
// and step back a year when that lands in the future (a Dec incident posted in Jan).
// ponytail: one offset per item, so an incident that spans a clock change is an hour out on one side
const STEP = new RegExp(`(${STAMP.source})\\s+([A-Za-z][A-Za-z ]{1,20}?)\\s+-\\s+`, "g");
export function steps(summary: string, date: Date): { at: Date; phase: string }[] {
  const raw = [...summary.matchAll(STEP)]
    .map((m) => {
      const zone = / ([A-Z]{2,5})$/.exec(m[1])![1];
      let at = new Date(`${m[1].replace(/\s+,|,/g, "").slice(0, -zone.length - 1)} ${date.getUTCFullYear()} UTC`);
      if (at.getTime() > date.getTime() + 86_400_000 * 31) at = new Date(at.setUTCFullYear(at.getUTCFullYear() - 1));
      return { at, phase: m[2], zone };
    })
    .filter((x) => !isNaN(x.at.getTime()));
  if (!raw.length) return [];
  const off = zoneOffset(raw[0].zone, raw[0].at, date);
  if (off === undefined) return []; // a zone we can't place: claim no times rather than wrong ones
  return raw.map((x) => ({ at: new Date(x.at.getTime() - off), phase: x.phase })).reverse();
}

// Google Cloud: "Incident began at 2026-10-19 23:00 and ended at 2026-10-20 05:08 (all times are US/Pacific)".
function pacific(local: string): Date {
  const guess = new Date(`${local.replace(" ", "T")}:00Z`);
  const off = new Intl.DateTimeFormat("en", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" })
    .formatToParts(guess)
    .find((p) => p.type === "timeZoneName")?.value; // "GMT-7"
  const h = Number(off?.replace("GMT", "") || 0);
  return new Date(guess.getTime() - h * 3_600_000);
}
export function googleSpan(summary: string): { start: Date; end?: Date } | null {
  const m = /began at (\d{4}-\d\d-\d\d \d\d:\d\d)(?: and ended at (\d{4}-\d\d-\d\d \d\d:\d\d))?/.exec(summary);
  return m ? { start: pacific(m[1]), end: m[2] ? pacific(m[2]) : undefined } : null;
}

export function parseFeed(xml: string): Feed {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Could not parse feed");
  const text = (el: Element | null, sel: string) => el?.querySelector(sel)?.textContent?.trim() ?? "";
  const isAtom = !!doc.querySelector("feed > entry, feed");
  const nodes = Array.from(doc.querySelectorAll(isAtom ? "entry" : "item"));

  const items = nodes.slice(0, 60).map((n): Item => {
    const title = text(n, "title");
    const summary = stripHtml(text(n, isAtom ? "summary, content" : "description")).slice(0, 2000);
    const link = isAtom ? (n.querySelector("link")?.getAttribute("href") ?? "") : text(n, "link");
    const date = new Date(text(n, isAtom ? "updated, published" : "pubDate") || 0);
    const c = classify(title, summary);
    const { update, phase } = splitUpdate(summary);
    // Statuspage uses "In progress" and "Completed" only for maintenance windows.
    const kind: Kind =
      c === "scheduled" || c === "maintenance" || /^(completed|in progress|scheduled)$/i.test(phase) ||
      /maintenance|scheduled/i.test(`${title} ${phase} ${update.slice(0, 200)}`)
        ? "maintenance"
        : /^\s*(notice|info|informational)\b/i.test(title)
          ? "notice"
          : "incident";
    const upcoming = c === "scheduled" || date.getTime() > Date.now(); // some pages date maintenance in the future
    let state: State = c === "scheduled" || upcoming ? "maintenance" : c;
    if (state !== "ok" && Date.now() - date.getTime() > STALE_MS) state = "ok";
    if (kind === "notice") state = "ok"; // announcements aren't outages
    const st = steps(summary, date);
    const g = st.length ? null : googleSpan(summary);
    // ponytail: feeds with one stamp (incident.io, Slack) give a point in time, not a span
    // Maintenance is announced ("Scheduled") long before it starts; count from "In progress".
    const begun = kind === "maintenance" ? st.find((x) => /in progress/i.test(x.phase)) : undefined;
    const start = begun?.at ?? st[0]?.at ?? g?.start ?? date;
    const end = state !== "ok" ? undefined : (st.at(-1)?.at ?? g?.end ?? date);
    return { title, link, date, summary, update, phase, state, kind, upcoming, start, end, steps: st };
  });
  items.sort((a, b) => b.date.getTime() - a.date.getTime());
  return { title: text(doc.documentElement, "title"), items };
}

// Worst current state across a feed's recent items.
export function currentState(feed: Feed): State {
  const now = feed.items.filter((i) => !i.upcoming);
  if (now.some((i) => i.state === "incident")) return "incident";
  if (now.some((i) => i.state === "maintenance")) return "maintenance";
  return "ok";
}

// Read directly when the status page allows it (CORS); otherwise go through our relay.
const needsRelay = new Set<string>();
export async function loadFeed(url: string, relay = false): Promise<Feed> {
  // The catalogue already knows which pages refuse browsers, so those skip the doomed direct attempt.
  if (!relay && !needsRelay.has(url)) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) return parseFeed(await res.text());
    } catch {
      // blocked by CORS or network: fall through to the relay
    }
    needsRelay.add(url);
  }
  const res = await fetch(`/api/feed?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error((await res.text()) || `Relay returned ${res.status}`);
  return parseFeed(await res.text());
}
