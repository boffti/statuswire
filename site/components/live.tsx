"use client";

// Everything on the page that reads the live feed: the question, the wall under it, every service as a logo, and what
// is open right now. One component, so asking about a service, or clicking its logo, puts it on the wall above.
// Vendor text is only ever rendered as text: it comes from other people's status pages.
import { SearchIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Result, Signal } from "@/components/wall";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { DEFAULT_IDS, type Source } from "@/lib/feeds";
import { loadHealth } from "@/lib/health";
import { entryKey, toReread } from "@/lib/reread";
import { cn } from "@/lib/utils";
import { loadOne, snapshot, type Now, type Snapshot } from "~/lib/feed";
import { Catalogue } from "~/components/catalogue";
import { OpenNow } from "~/components/open-now";
import { WallWindow } from "~/components/wall-window";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const MAX_ON_WALL = 8; // two incident cards side by side and two full rows of tiles
type Look = "ok" | "incident" | "maintenance" | "unread";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};
const safe = (u?: string) => (u && /^https:\/\//.test(u) ? u : undefined);
const lookOf = (n?: Now): Look => (!n || n.unread ? "unread" : n.state);
const SIG_CLASS: Record<Look, string> = { ok: "bg-sig-ok", incident: "bg-sig-down", maintenance: "bg-sig-maint", unread: "bg-transparent ring-[1.5px] ring-inset ring-muted-foreground" };

function Dot({ look, className }: { look: Look; className?: string }) {
  return look === "unread" ? <span className={cn("inline-block size-2 shrink-0 rounded-full", SIG_CLASS.unread, className)} /> : <Signal state={look} className={className} />;
}

export function Live() {
  const [data, setData] = useState<{ sources: Source[]; now: Snapshot } | null>(null);
  const [failed, setFailed] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [q, setQ] = useState("");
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
      const base = DEFAULT_IDS.filter((id) => has.has(id));
      // Lead with two incidents, newest first, so the cards share the top row instead of one stretching across it.
      const hot = Object.entries(d.now.vendors)
        .filter(([id, v]) => has.has(id) && !base.includes(id) && v.state === "incident" && !v.unread && v.open?.length)
        .sort((a, b) => Date.parse(b[1].open![0].at) - Date.parse(a[1].open![0].at))
        .map(([id]) => id);
      const already = base.filter((id) => d.now.vendors[id]?.state === "incident").length;
      setIds([...hot.slice(0, Math.max(0, 2 - already)), ...base]);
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

  // Each service on the wall reads its own 30 days once, and again only when its entry in the snapshot changes: every
  // read of the feed is billed. The others still refresh their component summary, which comes from the vendor.
  const read = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!data) return;
    const again = new Set(toReread(ids, data.now.vendors, read.current));
    for (const id of ids) {
      const s = byId.get(id);
      if (!s) continue;
      if (!again.has(id)) {
        if (s.url) loadHealth(s.url, s.health ? s.page : undefined).then((health) => setResults((prev) => (prev[id]?.feed ? { ...prev, [id]: { ...prev[id], health } } : prev)));
        continue;
      }
      const key = entryKey(data.now.vendors[id]);
      read.current[id] = key;
      loadOne(s, data.now.vendors[id]).then((r) => {
        // A read that failed is tried again next time rather than counted as done.
        if (r.error && read.current[id] === key) delete read.current[id];
        setResults((prev) => ({ ...prev, [id]: r }));
      });
    }
  }, [ids, data, byId]);

  const found = useMemo(() => {
    const n = norm(q);
    if (!n || !data) return [];
    const rank = (v: Source) => {
      const m = norm(v.name);
      return m === n ? 0 : m.startsWith(n) ? 1 : m.includes(n) ? 2 : norm(v.id).startsWith(n) ? 3 : 9;
    };
    return data.sources
      .map((v) => [rank(v), v] as const)
      .filter(([r]) => r < 9)
      .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length)
      .map(([, v]) => v);
  }, [q, data]);
  const best = found[0];

  const put = (s: Source) => {
    setQ(s.name);
    setIds((cur) => [s.id, ...cur.filter((id) => id !== s.id)].slice(0, MAX_ON_WALL));
  };
  const ask = (s: Source) => {
    put(s);
    document.getElementById("wall")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const now = data?.now;
  const suggestions = useMemo(() => {
    if (!data) return [];
    const hot = data.sources
      .filter((s) => data.now.vendors[s.id]?.state === "incident" && !data.now.vendors[s.id]?.unread)
      .sort((a, b) => Date.parse(data.now.vendors[b.id].open?.[0]?.at ?? "0") - Date.parse(data.now.vendors[a.id].open?.[0]?.at ?? "0"));
    const pick = [hot.find((s) => !ids.includes(s.id)), ...["stripe", "linear", "notion", "figma", "aws"].map((id) => byId.get(id))].filter((s): s is Source => !!s && !ids.includes(s.id));
    return pick.slice(0, 3);
  }, [data, ids, byId]);

  const sources = ids.map((id) => byId.get(id)).filter((s): s is Source => !!s);
  const groups = useMemo(() => {
    const g = new Map<string, Source[]>();
    for (const s of data?.sources ?? []) g.set(s.category, [...(g.get(s.category) ?? []), s]);
    return [...g].sort((a, b) => b[1].length - a[1].length);
  }, [data]);
  const loadOpen = useCallback((id: string) => loadOne(byId.get(id) ?? { id, name: id, url: "", page: "", category: "" }, now?.vendors[id]), [byId, now]);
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
        <div className="grid items-end gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)]">
          <div>
            <h1 className="text-[clamp(56px,7.6vw,120px)] leading-[0.94] font-medium tracking-[-0.05em]">
              Is it us,
              <br />
              or them?
            </h1>
            <p className="mt-6 max-w-[42ch] text-[clamp(17px,1.4vw,19px)] leading-relaxed text-secondary-foreground">
              The status pages of {data ? data.sources.length : "hundreds of"} services, side by side. Know in a glance whether the problem is yours.
            </p>
          </div>

          <div>
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                if (best) ask(best);
              }}
            >
              <label htmlFor="q" className="mb-2 block text-sm text-secondary-foreground">
                Which service is acting up?
              </label>
              <InputGroup className="h-12 rounded-xl text-base">
                <InputGroupAddon>
                  <SearchIcon strokeWidth={1.5} />
                </InputGroupAddon>
                <InputGroupInput id="q" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} placeholder="GitHub, Stripe, OpenAI" className="text-base" />
              </InputGroup>
            </form>

            <div aria-live="polite" className="mt-4 min-h-[88px]">
              {!q ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {suggestions.length > 0 && "Try"}
                  {suggestions.map((s) => (
                    <Button key={s.id} variant="secondary" size="sm" onClick={() => ask(s)}>
                      <Dot look={lookOf(now?.vendors[s.id])} className="size-1.5" />
                      {s.name}
                    </Button>
                  ))}
                  {failed && <span>The feed could not be read just now. Try again in a minute.</span>}
                </div>
              ) : best && now ? (
                <Answer source={best} now={now.vendors[best.id]} tick={tick} onWall={ids.includes(best.id)} onPut={() => ask(best)} />
              ) : (
                <div>
                  <p className="text-lg font-medium">Not one statuswire reads yet</p>
                  <p className="mt-1 text-sm text-secondary-foreground">On your own wall you can add any RSS or Atom status feed, including {q}&rsquo;s.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div id="wall" className="mt-12 scroll-mt-6">
          <WallWindow sources={sources} results={results} tick={tick} checked={now ? Date.parse(now.at) : 0} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-4">
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            A live wall. Hover over a bar to see what the vendor said, or click a service to open its status page.
          </p>
          <div className="ml-auto flex gap-3">
            <Button size="lg" render={<a href="https://app.statuswire.foo" />}>
              Open your own wall
            </Button>
            <Button size="lg" variant="outline" render={<a href="#run" />}>
              Run your own
            </Button>
          </div>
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
    </>
  );
}

// "Is it us, or them?" for one service, in plain words, from the snapshot.
function Answer({ source, now, tick, onWall, onPut }: { source: Source; now?: Now; tick: number; onWall: boolean; onPut: () => void }) {
  const look = lookOf(now);
  const o = look === "incident" ? (now?.open?.find((x) => x.kind === "incident") ?? now?.open?.[0]) : look === "maintenance" ? (now?.open?.[0] ?? now?.planned?.[0]) : undefined;
  const head = { incident: "Them, probably", maintenance: "Maybe them", ok: "Not them", unread: "Can't say" }[look];
  const line =
    look === "unread"
      ? `${source.name}'s status page could not be read just now, so this page will not guess.`
      : look === "incident"
        ? `${source.name} has an open incident: “${o?.title}”.`
        : look === "maintenance"
          ? `${source.name} has maintenance under way${o ? `: “${o.title}”` : ""}.`
          : `${source.name} reports no open incidents right now.`;
  const page = safe(source.page);
  return (
    <div>
      <p className="flex items-center gap-2.5 text-xl font-medium tracking-[-0.015em]">
        <Dot look={look} className="size-2.5" />
        {head}
      </p>
      <p className="mt-1 pl-5 text-secondary-foreground">{line}</p>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-sm text-muted-foreground">
        {o && tick > 0 && <span className="font-mono tabular-nums">{`${o.phase || "Open"}, posted ${ago(o.at, tick)} ago`}</span>}
        {look === "ok" && now?.last && tick > 0 && <span>Last incident {ago(now.last.at, tick)} ago</span>}
        {onWall ? (
          <span>On the wall below</span>
        ) : (
          <Button variant="link" size="xs" onClick={onPut} className="h-auto px-0 text-sm">
            Put it on the wall
          </Button>
        )}
        {page && (
          <a href={page} target="_blank" rel="noopener" className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground">
            {source.name}&rsquo;s status page
          </a>
        )}
      </p>
    </div>
  );
}
