"use client";

// Everything on the page that reads the live feed: the wall in the hero, the same wall where a team would see it, every
// service as a logo, and what is open right now. One component, so clicking a logo puts that service on the wall above.
// Vendor text is only ever rendered as text: it comes from other people's status pages.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Result } from "@/components/wall";
import { Button } from "@/components/ui/button";
import { DEFAULT_IDS, type Source } from "@/lib/feeds";
import { loadHealth } from "@/lib/health";
import { keptReads } from "@/lib/reread";
import { cn } from "@/lib/utils";
import { loadOne, snapshot, type Now, type Snapshot } from "~/lib/feed";
import { Catalogue } from "~/components/catalogue";
import { OpenNow } from "~/components/open-now";
import { Placements } from "~/components/placements";
import { PaidBill, Receipt } from "~/components/receipt";
import { WallWindow } from "~/components/wall-window";

const EDGE = "px-[clamp(20px,4vw,56px)]";

// Every read of the feed is billed. A service's 30 days are read once, then again only when its snapshot entry changes
// or the read failed, and the wall and "Open right now" share the read. A kept read still gets a fresh component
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

export function Live() {
  const [data, setData] = useState<{ sources: Source[]; now: Snapshot } | null>(null);
  const [failed, setFailed] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [tick, setTick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const d = await snapshot();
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
    const r = setInterval(() => document.hidden || refresh(), 60_000);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(r);
    };
  }, [refresh]);

  const byId = useMemo(() => new Map(data?.sources.map((s) => [s.id, s])), [data]);

  // Each service on the wall reads its own 30 days through `readOne`, so again only when its snapshot entry changes.
  useEffect(() => {
    if (!data) return;
    for (const id of ids) {
      const s = byId.get(id);
      if (s) readOne(s, data.now.vendors[id]).then((r) => setResults((prev) => ({ ...prev, [id]: r })));
    }
  }, [ids, data, byId]);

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
  const loadOpen = useCallback((id: string) => readOne(byId.get(id) ?? { id, name: id, url: "", page: "", category: "" }, now?.vendors[id]), [byId, now]);
  const open = useMemo(
    () =>
      Object.entries(now?.vendors ?? {})
        .flatMap(([id, v]) => (v.open ?? []).filter((o) => o.kind === "incident").map((o) => ({ ...o, id, name: byId.get(id)?.name ?? id })))
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 6),
    [now, byId],
  );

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
          <WallWindow address="app.statuswire.foo" sources={sources} results={results} tick={tick} checked={now ? Date.parse(now.at) : 0} />
        </div>
        <p className="mt-5 max-w-[60ch] text-sm text-muted-foreground">
          {failed ? "The feed could not be read just now. Try again in a minute." : "The real wall, live, with today\u2019s incidents. Hover over a bar to see what the vendor said, or click a service to open its status page."}
        </p>
      </section>

      <section id="where" className={cn(EDGE, "scroll-mt-4 border-t py-24")} aria-labelledby="where-title">
        <h2 id="where-title" className="max-w-[20ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
          Put it where your team already looks
        </h2>
        <p className="mt-3 max-w-[48ch] text-secondary-foreground">The same wall, live, in each place the app can put it.</p>
        <div className="mt-14">
          <Placements sources={sources} results={results} tick={tick} checked={now ? Date.parse(now.at) : 0} />
        </div>
      </section>

      <section className={cn(EDGE, "border-t py-24")} aria-labelledby="catalogue">
        <Catalogue sources={groups.flatMap(([, list]) => list)} now={now} onWall={ids} onPick={ask} />
        {failed && !data && <p className="mt-6 text-muted-foreground">The feed could not be read just now. Try again in a minute.</p>}
      </section>

      {open.length > 0 && (
        <section className={cn(EDGE, "border-t py-24")} aria-labelledby="open-now">
          <div className="flex flex-wrap items-baseline justify-between gap-x-10 gap-y-3">
            <h2 id="open-now" className="text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em]">
              Open right now
            </h2>
            <p className="text-secondary-foreground">Across all {data ? data.sources.length : "of them"}. Your wall shows only yours.</p>
          </div>
          <div className="mt-10">
            <OpenNow rows={open} tick={tick} load={loadOpen} />
          </div>
        </section>
      )}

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
    </>
  );
}
