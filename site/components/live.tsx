"use client";

// Everything on the page that reads the live feed: the wall in the hero, the same wall where a team would see it, every
// service as a logo. One component, so clicking a logo puts that service on the wall above.
// Vendor text is only ever rendered as text: it comes from other people's status pages.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DAY_MS, type Result } from "@/components/wall";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { DEFAULT_IDS, type Source } from "@/lib/feeds";
import { loadHealth } from "@/lib/health";
import { seeds } from "@/lib/live";
import { keptReads } from "@/lib/reread";
import { cn } from "@/lib/utils";
import { loadOne, snapshot, type Now, type Snapshot } from "~/lib/feed";
import { Activity } from "~/components/activity";
import { Alerts } from "~/components/alerts";
import { Catalogue } from "~/components/catalogue";
import { Commands } from "~/components/commands";
import { Placements, Tv } from "~/components/placements";
import { PaidBill, Receipt } from "~/components/receipt";
import { VendorMap } from "~/components/vendor-map";
import { WallWindow } from "~/components/wall-window";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const GH = "https://github.com/boffti/statuswire";

// Every read of the feed is billed. A service's 30 days are read once, then again only when its snapshot entry changes
// or the read failed, and every section that shows the service shares the read. A kept read still gets a fresh component
// summary, which comes from the vendor, as every read did before.
const kept = keptReads<Result>((r) => !!r.error);
function readOne(s: Source, now: Now | undefined): Promise<Result> {
  const { p, fresh } = kept(s.id, now, () => loadOne(s, now));
  if (fresh || !s.url) return p;
  return p.then(async (r) => (r.feed ? { ...r, health: await loadHealth(s.url, s.health ? s.page : undefined) } : r));
}

const MAX_ON_WALL = 10; // every wall on the page shows ten services
// ponytail: site-only fill after the app's six defaults, so the page's walls reach ten
const EXTRA_IDS = ["stripe", "datadog", "twilio", "supabase", "sentry", "atlassian"];

// Each other place on the page shows a wall of its own, the kind a team would put there. Pools hold a few more than fit,
// all with incident history in the feed; a service with an incident open now leads its set.
const SETS = {
  tv: { n: 8, pool: ["fastly", "akamai", "digitalocean", "hetzner", "linode", "render", "grafanacloud", "honeycomb"] },
  phone: { n: 6, pool: ["discord", "zoom", "notion", "dropbox", "linear", "1password"] },
  readme: { n: 4, pool: ["npm", "circleci", "docker", "codecov", "snyk", "browserstack"] },
  doc: { n: 9, pool: ["square", "paypal", "klarna", "plaid", "avalara", "easypost", "shipstation", "chargebee", "mailgun", "gocardless"] },
  chat: { n: 5, pool: ["gitlab", "buildkite", "netlify", "launchdarkly", "auth0"] },
};
// The activity lanes' own eight: a mix of short incidents, long ones and maintenance, none of them shown elsewhere on the page.
// The last lane goes to a service with maintenance planned in the next week, when one of PLANNED has any.
const ACTIVITY = ["jira", "zapier", "posthog", "hubspot", "bitbucket", "workos", "wasabi"];
const PLANNED = ["docusign", "zoominfo", "qualtrics", "splashtop"];
// Where the alerts section finds its incident: vendors that write something at every stage, none of them shown elsewhere.
const ALERTS = ["clerk", "resend", "pendo", "prisma", "bandwidth"];
export type Sets = Record<keyof typeof SETS, Source[]>;
function pick(d: { sources: Source[]; now: Snapshot }, { n, pool }: { n: number; pool: string[] }): Source[] {
  const has = pool.filter((id) => d.sources.some((s) => s.id === id));
  const open = (id: string) => d.now.vendors[id]?.state === "incident" && !d.now.vendors[id]?.unread && d.now.vendors[id]?.open?.length;
  const lead = has.filter(open).sort((a, b) => Date.parse(d.now.vendors[b].open![0].at) - Date.parse(d.now.vendors[a].open![0].at))[0];
  return [...(lead ? [lead] : []), ...has.filter((id) => id !== lead)].slice(0, n).map((id) => d.sources.find((s) => s.id === id)!);
}

export function Live() {
  const [data, setData] = useState<Awaited<ReturnType<typeof snapshot>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [tick, setTick] = useState(0);
  const [sec, setSec] = useState(0); // the hero's clock, every second; the rest of the page moves with `tick`
  const [tv, setTv] = useState(false);
  const [reading, setReading] = useState(false);

  const refresh = useCallback(async (again?: boolean) => {
    try {
      const d = await snapshot(again);
      setData(d);
      setFailed(false);
      return d;
    } catch {
      setFailed(true);
    }
  }, []);

  // First paint: the dashboard's default wall, plus the newest open incident anywhere, so the wall shows what one looks like.
  useEffect(() => {
    let alive = true;
    snapshot().then((d) => {
      if (!alive) return;
      setData(d);
      const has = new Set(d.sources.map((s) => s.id));
      const base = [...DEFAULT_IDS, ...EXTRA_IDS].filter((id) => has.has(id));
      // Lead with two incidents, newest first, so the cards share the top row instead of one stretching across it.
      const hot = Object.entries(d.now.vendors)
        .filter(([id, v]) => has.has(id) && !base.includes(id) && v.state === "incident" && !v.unread && v.open?.length)
        .sort((a, b) => Date.parse(b[1].open![0].at) - Date.parse(a[1].open![0].at))
        .map(([id]) => id);
      const already = base.filter((id) => d.now.vendors[id]?.state === "incident").length;
      setIds([...hot.slice(0, Math.max(0, 2 - already)), ...base].slice(0, MAX_ON_WALL));
      setTick(Date.now());
    }, () => setFailed(true));
    const t = setInterval(() => setTick(Date.now()), 15_000);
    const s = setInterval(() => document.hidden || setSec(Date.now()), 1000);
    const r = setInterval(() => document.hidden || refresh(), 60_000);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(s);
      clearInterval(r);
    };
  }, [refresh]);

  const reread = useCallback(() => {
    setReading(true);
    refresh(true).finally(() => setReading(false));
  }, [refresh]);

  // The app's own keys, where they mean something here: W puts the wall above in wall mode (Escape leaves it), R reads
  // the feed again. Not while typing, with a modifier held, or with a dialog or menu open, as in app/page.tsx.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]") || document.querySelector("[role=dialog], [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (k === "w" || (k === "escape" && tv)) setTv(!tv);
      else if (k === "r") reread();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [tv, reread]);

  const byId = useMemo(() => new Map(data?.sources.map((s) => [s.id, s])), [data]);

  const sets = useMemo(() => (data ? (Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, pick(data, v)])) as Sets) : undefined), [data]);
  // The phone and the doc page are drawn from the snapshot alone (lib/live.ts seeds: what is open, planned and last
  // ended), which costs no request. The hero and the TV, which show 30 days, read each service's own history.
  const seeded = useMemo<Record<string, Result>>(
    () => (data ? Object.fromEntries(Object.entries(seeds(data.now, data.read.at)).map(([id, feed]) => [id, { loading: false, feed }])) : {}),
    [data],
  );

  // Each service on the wall and the TV reads its own 30 days through `readOne`, so again only when its snapshot entry changes.
  useEffect(() => {
    if (!data) return;
    for (const id of new Set([...ids, ...(sets?.tv.map((s) => s.id) ?? [])])) {
      const s = byId.get(id);
      if (s) readOne(s, data.now.vendors[id]).then((r) => setResults((prev) => ({ ...prev, [id]: r })));
    }
  }, [ids, data, byId, sets]);

  const put = (s: Source) => {
    setIds((cur) => [s.id, ...cur.filter((id) => id !== s.id)].slice(0, MAX_ON_WALL));
  };
  const ask = (s: Source) => {
    put(s);
    document.getElementById("wall")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const now = data?.now;
  const sources = ids.map((id) => byId.get(id)).filter((s): s is Source => !!s);
  const groups = useMemo(() => {
    const g = new Map<string, Source[]>();
    for (const s of data?.sources ?? []) g.set(s.category, [...(g.get(s.category) ?? []), s]);
    return [...g].sort((a, b) => b[1].length - a[1].length);
  }, [data]);
  const loadPast30 = useCallback((id: string) => readOne(byId.get(id) ?? { id, name: id, url: "", page: "", category: "" }, now?.vendors[id]), [byId, now]);
  const lanes = useMemo(() => {
    const soon = (id: string) => data!.now.vendors[id]?.planned?.some((p) => { const d = Date.parse(p.at) - data!.read.at; return d > 0 && d < 7 * DAY_MS; });
    return data ? [...ACTIVITY, PLANNED.find(soon) ?? "contentful"].map((id) => byId.get(id)).filter((s): s is Source => !!s) : [];
  }, [data, byId]);

  return (
    <>
      <section className={cn(EDGE, "pt-[clamp(40px,8vh,96px)] pb-24")}>
        <h1 className="text-[clamp(44px,6.4vw,96px)] leading-[0.98] font-medium tracking-[-0.045em] text-balance">
          Every vendor you depend on, <br className="max-lg:hidden" />
          on one screen.
        </h1>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
          <p className="max-w-[46ch] text-[clamp(17px,1.4vw,19px)] leading-relaxed text-secondary-foreground">
            statuswire reads the status pages of {data ? data.sources.length : "hundreds of"} services and puts the ones you pick side by side. Free and open source.
          </p>
          <div id="hero-actions" className="flex gap-3">
            <Button size="lg" render={<a href="https://app.statuswire.foo" />}>
              Open the wall
            </Button>
            <Button size="lg" variant="outline" render={<a href="#run" />}>
              Run your own
            </Button>
          </div>
        </div>

        <div id="wall" className="mt-12 scroll-mt-6">
          {tv ? (
            <Tv sources={sources} results={results} tick={sec || tick} checked={now ? Date.parse(now.at) : 0} seconds />
          ) : (
            <WallWindow address="app.statuswire.foo" sources={sources} results={results} tick={sec || tick} checked={now ? Date.parse(now.at) : 0} seconds />
          )}
        </div>
        <div className="mt-5 flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            {failed
              ? "The feed could not be read just now. Try again in a minute."
              : tv
                ? "Wall mode, as a TV shows it: only the tiles, scaled to the screen."
                : "The real wall, live, with today\u2019s incidents. Hover over a bar to see what the vendor said, or click a service to open its status page."}
          </p>
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="xs" className="text-muted-foreground" aria-pressed={tv} onClick={() => setTv(!tv)}>
              {tv ? "Leave wall mode" : "Wall mode"} <Kbd className="h-4 min-w-4 text-[10px]">W</Kbd>
            </Button>
            <Button variant="ghost" size="xs" className="text-muted-foreground" disabled={reading || !data} onClick={reread}>
              {reading ? "Reading the feed" : "Read the feed again"} <Kbd className="h-4 min-w-4 text-[10px]">R</Kbd>
            </Button>
          </div>
        </div>
      </section>

      <VendorMap now={data?.now} failed={failed} edge={EDGE} />

      <section className={cn(EDGE, "border-t py-24")} aria-labelledby="activity-title">
        <h2 id="activity-title" className="max-w-[20ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
          What happened while you were away
        </h2>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <p className="max-w-[52ch] text-secondary-foreground">The last 30 days on one timeline, a lane for each service. Each bar is an incident or maintenance, as the vendor reported it.</p>
          <Button variant="outline" render={<a href="https://app.statuswire.foo/activity" />}>
            See your own services
          </Button>
        </div>
        <div className="mt-10">
          {tick > 0 && lanes.length > 0 && <Activity sources={lanes} version={JSON.stringify(lanes.map((s) => now?.vendors[s.id]))} load={(s) => loadPast30(s.id)} tick={tick} />}
        </div>
      </section>

      <section id="where" className={cn(EDGE, "scroll-mt-4 border-t py-24")} aria-labelledby="where-title">
        <h2 id="where-title" className="max-w-[20ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
          Put it where your team already looks
        </h2>
        <p className="mt-3 max-w-[48ch] text-secondary-foreground">A wall in each place the app can put it, live, each with the services a team would put there.</p>
        <div className="mt-14">
          {sets && <Placements sets={sets} results={{ ...seeded, ...results }} tick={tick} checked={now ? Date.parse(now.at) : 0} />}
        </div>
      </section>

      <section id="alerts" className={cn(EDGE, "scroll-mt-4 border-t py-24")} aria-labelledby="alerts-title">
        <div className="grid items-end gap-x-8 gap-y-8 lg:grid-cols-2">
          <div>
            <h2 id="alerts-title" className="max-w-[16ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
              Hear about it in Slack or Discord
            </h2>
            <p className="mt-3 max-w-[48ch] text-secondary-foreground">Pick the services you depend on. When one opens, updates or resolves an incident, your channel gets it in the vendor&rsquo;s own words.</p>
          </div>
          <div>
            <ul className="space-y-2 text-secondary-foreground">
              <li>No account needed.</li>
              <li>A test message goes first, so you know it works.</li>
              <li>Stop any time, from a link in the message.</li>
            </ul>
            <Button size="lg" className="mt-6" render={<a href="https://app.statuswire.foo/alerts" />}>
              Set up alerts
            </Button>
          </div>
        </div>
        <div className="mt-14">
          {data && <Alerts pool={ALERTS.map((id) => byId.get(id)).filter((s): s is Source => !!s)} now={data.now} slack={byId.get("slack")} discord={byId.get("discord")} tick={tick} />}
        </div>
      </section>

      <section className={cn(EDGE, "border-t py-24")} aria-labelledby="catalogue">
        <Catalogue sources={groups.flatMap(([, list]) => list)} now={now} onWall={ids} onPick={ask} />
        {failed && !data && <p className="mt-6 text-muted-foreground">The feed could not be read just now. Try again in a minute.</p>}
      </section>

      <section className={cn(EDGE, "border-t py-32")} aria-labelledby="price">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <h2 id="price" className="max-w-[20ch] text-[clamp(30px,3.8vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
            A wall of status pages, priced two ways
          </h2>
          <Button size="lg" render={<a href="https://app.statuswire.foo" />}>
            Open the wall
          </Button>
        </div>
        <div className="mt-14 grid grid-cols-1 items-start gap-10 md:grid-cols-2 lg:gap-16">
          <PaidBill />
          <Receipt sources={sources} total={data?.sources.length ?? 0} />
        </div>
      </section>

      <section id="run" className={cn(EDGE, "scroll-mt-4 border-t py-24")} aria-labelledby="run-title">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div>
            <h2 id="run-title" className="text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em]">
              Run it, read it, embed it
            </h2>
            <p className="mt-3 max-w-[48ch] text-secondary-foreground">The wall alone or with its own feed service, one open file with every service in it, or one line in a README.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" render={<a href={`${GH}/blob/main/docs/self-host.md`} />}>
              Self-hosting guide
            </Button>
            <Button variant="outline" render={<a href="https://github.com/boffti/statuswire-feeds" />}>
              Feed source
            </Button>
          </div>
        </div>
        <div id="feed" className="mt-10 scroll-mt-24">
          <Commands sources={sources} snap={data ?? undefined} now={sec || tick} failed={failed} reading={reading} onReread={reread} />
        </div>
      </section>
    </>
  );
}
