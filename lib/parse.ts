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
const STAMP = /[A-Z][a-z]{2} ?\d{1,2} ?, ?\d{1,2}:\d{2} UTC/;
export function splitUpdate(summary: string): { update: string; phase: string } {
  const sp = new RegExp(`^${STAMP.source}\\s+([A-Za-z][A-Za-z ]{1,20}?)\\s+-\\s+`).exec(summary);
  if (sp) {
    const rest = summary.slice(sp[0].length);
    const next = STAMP.exec(rest);
    return { phase: sp[1], update: (next ? rest.slice(0, next.index) : rest).trim() };
  }
  const io = /^Status:\s*([A-Za-z ]+?)\s+(?=[A-Z])/.exec(summary);
  if (io) return { phase: io[1], update: summary.slice(io[0].length).replace(/\s*Affected components.*$/, "").trim() };
  return { phase: "", update: summary };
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
    return { title, link, date, summary, update, phase, state, kind, upcoming };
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
export async function loadFeed(url: string): Promise<Feed> {
  if (!needsRelay.has(url)) {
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
