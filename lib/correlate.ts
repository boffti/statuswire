// Several services on one wall reporting incidents close together, where their own words name the same upstream
// provider. It says only what the vendors wrote and when: never that one caused the other.

// Upstream providers, found by name in what a vendor wrote about its incident (title and updates). Nothing else is read.
// ponytail: names in the vendor's own text only; a hand-kept map of who runs on which host would catch vendors that
// stay silent about their provider, add one (with a source per entry) if the silent ones matter.
const NAMES: [string, RegExp][] = [
  ["AWS", /\b(aws|amazon web services|amazon (s3|ec2|sqs|rds|cloudfront|dynamodb))\b/i],
  ["Cloudflare", /\bcloudflare\b/i],
  ["Azure", /\bazure\b/i],
  ["Google Cloud", /\b(google cloud|gcp)\b/i],
  ["Fastly", /\bfastly\b/i],
  ["Akamai", /\bakamai\b/i],
  ["Okta", /\bokta\b/i],
];
// AWS writes its regions like "us-east-1". Other clouds write theirs differently ("us-east1", "East US").
const AWS_REGION = /\b(us|eu|ap|sa|ca|me|af|il|mx)-(east|west|north|south|central|northeast|southeast|northwest|southwest)-\d\b/gi;

// Every upstream a piece of text names. An AWS region also counts as naming AWS.
export function upstreams(text: string): string[] {
  const out = new Set(NAMES.filter(([, re]) => re.test(text)).map(([name]) => name));
  for (const [r] of text.matchAll(AWS_REGION)) out.add("AWS").add(`AWS ${r.toLowerCase()}`);
  return [...out];
}

export const WINDOW_MS = 60 * 60_000; // how close together the incidents must start. ponytail: fixed, tune by eye

type Open<S> = { source: S; item: { title: string; summary: string; update: string; start: Date; steps: { text?: string }[] } };
type Named = { id: string; name: string };
export type Together<S extends Named = Named> = { count: number; minutes: number; upstream: string; services: { source: S; name: string; title: string; start: number }[] };

// The biggest group of services whose own incident text names the same upstream, with incidents that started within
// WINDOW_MS of each other; at least two. A service that names nothing is never in it, however close its start. One
// service counts once, however many incidents it has open. Undefined when there is no such group.
export function together<S extends Named>(open: Open<S>[]): Together<S> | undefined {
  const by = new Map<string, { source: S; name: string; title: string; start: number; names: Set<string> }>();
  for (const { source, item } of open) {
    const text = [item.title, item.summary, item.update, ...item.steps.map((s) => s.text ?? "")].join(" ");
    const v = by.get(source.id) ?? { source, name: source.name, title: item.title, start: item.start.getTime(), names: new Set<string>() };
    if (item.start.getTime() < v.start) Object.assign(v, { title: item.title, start: item.start.getTime() });
    for (const u of upstreams(text)) v.names.add(u);
    by.set(source.id, v);
  }
  const all = [...by.values()].sort((a, b) => a.start - b.start);
  let best: Together<S> | undefined;
  // ponytail: every window start against every service, O(n²); a wall holds tens of services, not thousands
  for (const first of all) {
    if (!first.names.size) continue;
    const window = all.filter((v) => v.start >= first.start && v.start - first.start <= WINDOW_MS);
    const counts = new Map<string, number>();
    for (const v of window) for (const u of v.names) counts.set(u, (counts.get(u) ?? 0) + 1);
    // Most services naming it wins; on a tie the more exact name ("AWS us-east-1" over "AWS").
    const [upstream, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0] ?? ["", 0];
    if (n < 2 || (best && n <= best.count)) continue;
    const group = window.filter((v) => v.names.has(upstream));
    best = {
      count: group.length,
      minutes: Math.max(1, Math.ceil((group.at(-1)!.start - group[0].start) / 60_000)),
      upstream,
      services: group.map((v) => ({ source: v.source, name: v.name, title: v.title, start: v.start })),
    };
  }
  return best;
}

// The catalogue vendor each upstream name is. Okta has no catalogue entry, so it has none.
const VENDOR: Record<string, string> = { AWS: "aws", Cloudflare: "cloudflare", Azure: "azure", "Google Cloud": "gcp", Fastly: "fastly", Akamai: "akamai" };
const base = (upstream: string) => (upstream.startsWith("AWS") ? "AWS" : upstream);
export const upstreamId = (upstream: string): string | undefined => VENDOR[base(upstream)];

// The upstream a service is, if it is one: by catalogue id, or a pasted feed by the same name.
export const upstreamOf = (s: Named): string | undefined =>
  Object.keys(VENDOR).find((u) => VENDOR[u] === s.id || u.toLowerCase() === s.name.toLowerCase());

// Every other service with an open incident whose text names the upstream, once each, in the order given (the wall's
// own services first, then the catalogue's). No time window: the provider's own incident is open, and these are too.
export function namingIt<S extends Named>(upstream: string, open: Open<S>[], self: string): Together<S>["services"] {
  const out = new Map<string, Together<S>["services"][number]>();
  for (const { source, item } of open) {
    if (source.id === self || out.has(source.id)) continue;
    const text = [item.title, item.summary, item.update, ...item.steps.map((s) => s.text ?? "")].join(" ");
    if (upstreams(text).includes(base(upstream))) out.set(source.id, { source, name: source.name, title: item.title, start: item.start.getTime() });
  }
  return [...out.values()];
}

// The service on the wall that is the upstream itself: the catalogue vendor, or a pasted feed by the same name.
// ponytail: a pasted feed matches by name alone; "Cloudflare" pasted from anywhere counts as Cloudflare
export const upstreamOnWall = <S extends Named>(upstream: string, sources: S[]): S | undefined =>
  sources.find((s) => s.id === upstreamId(upstream) || s.name.toLowerCase() === base(upstream).toLowerCase());

// The wall's line for it: two reported facts, the timing and the shared name.
export function togetherLine(t: Together): string {
  const when = t.minutes === 1 ? "a minute" : `${t.minutes} minutes`;
  return `${t.count} of your services name ${t.upstream} in incidents that started within ${when} of each other`;
}

// ---------- many companies naming one provider (HIG-423) ----------
// Several separate companies anywhere in the catalogue have open incidents whose own words name the same provider,
// started within CROWD_MS of each other. The provider need not report anything itself. It says only who wrote what,
// and when: never that the provider is down, that it caused anything, or that anyone else is affected.

export const CROWD_MS = 6 * 60 * 60_000; // ponytail: fixed; 6h keeps the 13 Dec 2026 Azure card until its last namer resolves (correlate.check.ts)
export const CROWD_MIN = 3; // separate companies; two was a coincidence more than once in the 30 days replayed

// Who names a provider for this purpose: by name only. A bare AWS region does not count, since a region names a place,
// not who runs it (Checkly's "us-west-1" on 1 Dec 2026 was about Cogent). The on-wall group (`together`) still counts it.
export const namesIn = (text: string): string[] => NAMES.filter(([name, re]) => VENDOR[name] && re.test(text)).map(([name]) => name);

// One company, however many catalogue entries it has: the catalogue domain's name without its suffix, so Datadog
// (datadoghq.com) and Datadog EU (datadoghq.eu) are one. A service with no domain is its own company.
// ponytail: the label before the last, or the one before that under a two-letter country code ("bbc.co.uk");
// no public-suffix list.
export function company(s: Named & { domain?: string }): string {
  if (!s.domain) return s.id;
  const parts = s.domain.toLowerCase().split(".");
  const under = parts.length >= 3 && parts.at(-1)!.length === 2 && /^(co|com|org|net|ac|gov|edu)$/.test(parts.at(-2)!);
  return parts.at(under ? -3 : -2) ?? s.domain;
}

type Said<S> = { source: S; item: Open<S>["item"] & { link?: string } };
export type Naming<S extends Named = Named> = { source: S; name: string; title: string; words: string; start: number; link?: string };
export type Crowd<S extends Named = Named> = { upstream: string; companies: number; services: Naming<S>[] };

// The words a service used: its title when the title names the provider, else the first text that does. A long one is
// cut to about 200 characters around the provider's name, so the quote always contains it.
export function wordsFor(item: Said<unknown>["item"], upstream: string, max = 200): string {
  const re = NAMES.find(([n]) => n === upstream)![1];
  const said = [item.title, item.update, item.summary, ...item.steps.map((s) => s.text ?? "")].find((t) => t && re.test(t)) ?? item.title;
  if (said.length <= max) return said;
  const at = said.search(re);
  const from = Math.max(0, Math.min(at - Math.floor(max / 3), said.length - max));
  const cut = said.slice(from, from + max).trim();
  return `${from > 0 ? "…" : ""}${cut}${from + max < said.length ? "…" : ""}`;
}

// For each provider, the biggest set of companies whose open incidents name it and started within CROWD_MS of each
// other; at least CROWD_MIN. Most companies first. `open` is every open incident the wall knows: its own services' in
// full, the rest of the catalogue's titles from the snapshot.
export function crowds<S extends Named & { domain?: string }>(open: Said<S>[]): Crowd<S>[] {
  const out: Crowd<S>[] = [];
  for (const [upstream] of NAMES.filter(([n]) => VENDOR[n])) {
    const by = new Map<string, Naming<S>>();
    for (const { source, item } of open) {
      if (source.id === VENDOR[upstream]) continue;
      const text = [item.title, item.summary, item.update, ...item.steps.map((s) => s.text ?? "")].join(" ");
      if (!namesIn(text).includes(upstream)) continue;
      const was = by.get(source.id);
      if (!was || item.start.getTime() < was.start)
        by.set(source.id, { source, name: source.name, title: item.title, words: wordsFor(item, upstream), start: item.start.getTime(), link: item.link });
    }
    const all = [...by.values()].sort((a, b) => a.start - b.start);
    let best: Crowd<S> | undefined;
    // ponytail: every start against every other, O(n²); one provider is named by tens of services at most
    for (const first of all) {
      const window = all.filter((v) => v.start >= first.start && v.start - first.start <= CROWD_MS);
      const companies = new Set(window.map((v) => company(v.source))).size;
      if (companies >= CROWD_MIN && (!best || companies > best.companies)) best = { upstream, companies, services: window };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.companies - a.companies);
}

// The card's lines. Each one reports what was written and where; none says the provider is down or has a problem.
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const crowdLine = (c: Crowd) => `${plural(c.services.length, "service names", "services name")} ${c.upstream} in their incidents`;
// `reports`: whether the provider's own status page shows an open incident; undefined when the wall cannot tell. Said
// only when it shows none, and only about that page: a provider can tell its customers elsewhere.
export const ownLine = (upstream: string, reports: boolean | undefined) => (reports === false ? `${upstream}'s status page shows no open incident.` : undefined);

type Read = { feed?: { items: { state: string; upcoming?: boolean }[] }; error?: string; stale?: boolean };
// Whether the provider's status page shows an open incident, from a read that is current: the wall's own when the
// provider is on it and that read succeeded last time, else the feed service's snapshot (which leaves out any vendor
// its reader could not read just now). Undefined when neither, so nothing is said.
export function ownReport(wallRead: Read | undefined, onWall: boolean, snapshot: Read["feed"] | undefined): boolean | undefined {
  const feed = onWall ? (wallRead?.feed && !wallRead.error && !wallRead.stale ? wallRead.feed : undefined) : snapshot;
  return feed ? feed.items.some((i) => i.state === "incident" && !i.upcoming) : undefined;
}
export const listLine = (upstream: string, n: number) => `${plural(n, "of your services lists", "of your services list")} ${upstream} as a provider.`;
