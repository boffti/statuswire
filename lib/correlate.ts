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
