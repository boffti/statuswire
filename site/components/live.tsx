"use client";

// Everything on the page that reads the live feed: the question, the wall under it, every service as a lamp, and what
// is open right now. One component, so asking about a service, or clicking its lamp, puts it on the wall above.
// Vendor text is only ever rendered as text: it comes from other people's status pages.
import { SearchIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Hint, type Result, Signal } from "@/components/wall";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { DEFAULT_IDS, type Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import { loadAll, loadOne, type Now, type Snapshot } from "~/lib/feed";
import { WallWindow } from "~/components/wall-window";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const MAX_ON_WALL = 7; // one incident card and two full rows of tiles
const WORD = { ok: "No incidents", incident: "Incident open", maintenance: "Maintenance under way", unread: "Could not be read just now" } as const;
type Look = keyof typeof WORD;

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
      const d = await loadAll();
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
    loadAll().then((d) => {
      if (!alive) return;
      setData(d);
      const has = new Set(d.sources.map((s) => s.id));
      const hot = Object.entries(d.now.vendors)
        .filter(([id, v]) => has.has(id) && v.state === "incident" && !v.unread && v.open?.length)
        .sort((a, b) => Date.parse(b[1].open![0].at) - Date.parse(a[1].open![0].at))[0]?.[0];
      const base = DEFAULT_IDS.filter((id) => has.has(id));
      const anyHot = base.some((id) => d.now.vendors[id]?.state === "incident");
      setIds(anyHot || !hot ? base : [hot, ...base]);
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

  // Each service on the wall reads its own 30 days, again whenever the snapshot moves on.
  useEffect(() => {
    if (!data) return;
    for (const id of ids) {
      const s = byId.get(id);
      if (s) loadOne(s, data.now.vendors[id]).then((r) => setResults((prev) => ({ ...prev, [id]: r })));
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
  const count = useMemo(() => {
    const c: Record<Look, number> = { ok: 0, incident: 0, maintenance: 0, unread: 0 };
    for (const s of data?.sources ?? []) c[lookOf(now?.vendors[s.id])]++;
    return c;
  }, [data, now]);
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
              statuswire reads the status pages of {data ? data.sources.length : "hundreds of"} services and puts the ones you depend on side by side, so you know in a glance whether
              the problem is yours.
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
                Ask about a service you depend on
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
            This is the wall, live, drawn by the same code as the app. Hover a bar or a day for the vendor&rsquo;s own words; click a card to open their status page.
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
        <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div>
            <h2 id="catalogue" className="text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em] text-balance">
              Every service it reads, right now
            </h2>
            <p className="mt-3 max-w-[44ch] text-secondary-foreground">One square per service, lit from the same feed. Click one to put it on the wall above.</p>
            <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4">
              {(
                [
                  ["ok", "fine"],
                  ["incident", "with an incident"],
                  ["maintenance", "in maintenance"],
                  ["unread", "could not be read"],
                ] as const
              ).map(([k, label]) => (
                <div key={k}>
                  <dd className="text-[28px] leading-none font-medium tracking-tight tabular-nums">{data ? count[k] : "–"}</dd>
                  <dt className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
                    <Dot look={k} className="size-1.5" />
                    {label}
                  </dt>
                </div>
              ))}
            </dl>
          </div>
          <div className="grid content-start gap-1">
            {groups.map(([name, list]) => (
              <div key={name} className="grid gap-x-6 gap-y-2 py-1.5 sm:grid-cols-[140px_minmax(0,1fr)]">
                <h3 className="flex justify-between gap-2 text-[13px] leading-[14px] text-muted-foreground">
                  {name}
                  <span className="font-mono text-xs tabular-nums opacity-70">{list.length}</span>
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((s) => {
                    const v = now?.vendors[s.id];
                    const look = lookOf(v);
                    const o = v?.open?.[0] ?? v?.planned?.[0];
                    return (
                      <Hint
                        key={s.id}
                        className="w-72"
                        render={
                          <button
                            type="button"
                            aria-label={`${s.name}: ${WORD[look]}`}
                            onClick={() => ask(s)}
                            className={cn(
                              "size-3.5 rounded-[4px] transition-[opacity,scale] duration-150 [animation:lamp-on_0.6s_var(--ease-out-soft)_backwards] hover:scale-125 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                              SIG_CLASS[look],
                              look === "ok" && "opacity-45",
                              ids.includes(s.id) && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                            )}
                          />
                        }
                      >
                        <p className="flex items-center gap-2 text-[13px] font-medium">
                          <Dot look={look} className="size-1.5" />
                          {s.name}
                          <span className="ml-auto font-normal text-muted-foreground">{s.category}</span>
                        </p>
                        <p className="text-secondary-foreground">{WORD[look]}</p>
                        {look !== "ok" && o && <p className="line-clamp-2 text-muted-foreground">{o.title}</p>}
                        <p className="border-t pt-2 text-[11px] text-muted-foreground">{ids.includes(s.id) ? "On the wall above" : "Click to put it on the wall above"}</p>
                      </Hint>
                    );
                  })}
                </div>
              </div>
            ))}
            {!data && <p className="text-muted-foreground">{failed ? "The feed could not be read just now. Try again in a minute." : "Reading the feed"}</p>}
          </div>
        </div>
      </section>

      {open.length > 0 && (
        <section className={cn(EDGE, "border-t py-24")} aria-labelledby="open-now">
          <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[340px_minmax(0,1fr)]">
            <div>
              <h2 id="open-now" className="text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em]">
                Open right now
              </h2>
              <p className="mt-3 max-w-[44ch] text-secondary-foreground">The newest incidents across every service. On your own wall you see only the services you chose.</p>
            </div>
            <ul className="border-t">
              {open.map((o) => (
                <li key={o.id + o.link}>
                  <a
                    href={safe(o.link) ?? "#"}
                    target="_blank"
                    rel="noopener"
                    className="group grid grid-cols-[8px_minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 border-b py-3.5 text-[15px] sm:grid-cols-[8px_160px_minmax(0,1fr)_auto]"
                  >
                    <Signal state="incident" className="self-center" />
                    <span>{o.name}</span>
                    <span className="truncate text-secondary-foreground transition-colors duration-150 group-hover:text-foreground max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2">
                      {o.title}
                    </span>
                    <span className="font-mono text-[13px] text-muted-foreground tabular-nums">{tick ? `${ago(o.at, tick)} ago` : ""}</span>
                  </a>
                </li>
              ))}
            </ul>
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
