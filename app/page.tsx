"use client";

import { ArrowUpRightIcon, MaximizeIcon, MinimizeIcon, PanelRightCloseIcon, PanelRightOpenIcon, PlusIcon, RefreshCwIcon, SearchIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { toastManager } from "@/components/ui/toast";
import { DEFAULT_IDS, POPULAR, type Source } from "@/lib/feeds";
import { currentState, type Feed, type Item, loadFeed, type State } from "@/lib/parse";
import { cn } from "@/lib/utils";

const STORE_KEY = "statuswire:v1";
const RAIL_KEY = "statuswire:rail";
const REFRESH_MS = 2 * 60 * 1000;
const DAYS = 30;
const DAY_MS = 86_400_000;

type Saved = { ids: string[]; custom: Source[] };
type Result = { feed?: Feed; error?: string; loading: boolean };

// ---------- formatting ----------

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(d: Date, now: number) {
  const s = (d.getTime() - now) / 1000;
  for (const [unit, n] of [["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  }
  return "just now";
}
const utcTime = (d: Date) => `${d.toISOString().slice(11, 16)} UTC`;
const utcDay = (d: Date) => d.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

// ---------- signal light: the one animated thing, only when something is live ----------

const SIG: Record<State, string> = { ok: "bg-sig-ok", incident: "bg-sig-down", maintenance: "bg-sig-maint" };
const LABEL: Record<State, string> = { ok: "Operational", incident: "Incident", maintenance: "Maintenance" };

function Signal({ state, live, className }: { state: State; live?: boolean; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-2 shrink-0 rounded-full", SIG[state], className)}>
      {live && state !== "ok" && (
        <span className={cn("absolute inset-0 rounded-full [animation:signal_1.6s_var(--ease-out-soft)_infinite]", SIG[state])} />
      )}
    </span>
  );
}

// ---------- fit N tiles into the available box without scrolling ----------

function useFitGrid(count: number) {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Pick the column count whose tiles stay closest to a 16:10 shape while being as large as possible.
  let best = { cols: 1, rows: Math.max(count, 1), score: -1 };
  for (let cols = 1; cols <= Math.max(count, 1); cols++) {
    const rows = Math.ceil(count / cols);
    const score = Math.min(size.w / cols / 1.6, size.h / rows); // usable height of a 16:10 tile
    if (score > best.score) best = { cols, rows, score };
  }
  return { ref, cols: best.cols, rows: best.rows };
}

// ---------- side rail: scrollable, but returns to the newest entries after a pause ----------

const RAIL_RETURN_MS = 30_000;

function useAutoTop(delay: number, contentKey: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovering = useRef(false);
  const [more, setMore] = useState(false); // is there content below the fold? drives the bottom fade

  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, []);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    const el = ref.current;
    if (!el || el.scrollTop === 0 || hovering.current) return;
    timer.current = setTimeout(() => el.scrollTo({ top: 0, behavior: "smooth" }), delay);
  }, [delay]);

  useEffect(() => measure(), [measure, contentKey]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    ref,
    more,
    onScroll: () => {
      measure();
      schedule();
    },
    // Don't yank the list away while someone is reading it.
    hold: () => {
      hovering.current = true;
      clearTimeout(timer.current);
    },
    release: () => {
      hovering.current = false;
      schedule();
    },
  };
}

// ---------- page ----------

export default function Home() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [clock, setClock] = useState<Date | null>(null);
  const [selected, setSelected] = useState<Source | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  useEffect(() => setRailOpen(localStorage.getItem(RAIL_KEY) !== "closed"), []);
  const toggleRail = () =>
    setRailOpen((o) => {
      localStorage.setItem(RAIL_KEY, o ? "closed" : "open");
      return !o;
    });

  // The list lives in this browser only.
  useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem(STORE_KEY) ?? "") as Saved);
    } catch {
      setSaved({ ids: DEFAULT_IDS, custom: [] });
    }
  }, []);
  useEffect(() => {
    if (saved) localStorage.setItem(STORE_KEY, JSON.stringify(saved));
  }, [saved]);

  // Wall clock, for people glancing at a dedicated screen.
  useEffect(() => {
    setClock(new Date());
    const t = setInterval(() => setClock(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const sources = useMemo<Source[]>(
    () => (saved ? [...POPULAR.filter((p) => saved.ids.includes(p.id)), ...saved.custom] : []),
    [saved],
  );

  const refresh = useCallback(async (list: Source[]) => {
    setResults((r) => Object.fromEntries(list.map((s) => [s.id, { ...r[s.id], loading: true }])));
    await Promise.all(
      list.map(async (s) => {
        try {
          const feed = await loadFeed(s.url);
          setResults((r) => ({ ...r, [s.id]: { feed, loading: false } }));
        } catch (e) {
          setResults((r) => ({ ...r, [s.id]: { error: e instanceof Error ? e.message : "Failed", loading: false } }));
        }
      }),
    );
    setCheckedAt(new Date());
  }, []);

  useEffect(() => {
    if (!sources.length) return;
    refresh(sources);
    const t = setInterval(() => refresh(sources), REFRESH_MS);
    return () => clearInterval(t);
  }, [sources, refresh]);

  const loading = sources.some((s) => results[s.id]?.loading !== false);
  const now = checkedAt?.getTime() ?? 0;

  const open = sources.flatMap((source) =>
    (results[source.id]?.feed?.items ?? []).filter((i) => i.state !== "ok" && !i.upcoming).map((item) => ({ source, item })),
  );
  const down = new Set(open.filter((o) => o.item.state === "incident").map((o) => o.source.id));

  const recent = useMemo(() => {
    if (!checkedAt) return [];
    return sources
      .flatMap((source) => (results[source.id]?.feed?.items ?? []).map((item) => ({ source, item })))
      .filter(({ item }) => item.kind === "incident" && item.state === "ok" && checkedAt.getTime() - item.date.getTime() < 14 * DAY_MS)
      .sort((a, b) => b.item.date.getTime() - a.item.date.getTime())
      .slice(0, 24);
  }, [sources, results, checkedAt]);

  const toggle = (id: string, on: boolean) => setSaved((s) => s && { ...s, ids: on ? [...s.ids, id] : s.ids.filter((x) => x !== id) });
  const remove = (s: Source) => {
    setSaved((x) => x && { ids: x.ids.filter((i) => i !== s.id), custom: x.custom.filter((c) => c.id !== s.id) });
    setSelected(null);
  };
  const addCustom = (s: Source) => setSaved((x) => x && { ...x, custom: [...x.custom, s] });

  const rail = useAutoTop(RAIL_RETURN_MS, recent.length);
  const tiles = saved ? sources : Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: "" }) as Source);
  const grid = useFitGrid(tiles.length);

  const ready = saved && checkedAt;
  const summaryState: State = down.size ? "incident" : open.length ? "maintenance" : "ok";
  const summary = !ready
    ? "Checking your services"
    : down.size
      ? `${down.size} of ${sources.length} services have an open incident`
      : open.length
        ? `All ${sources.length} running, maintenance under way`
        : `All ${sources.length} services operational`;

  return (
    // Locked to the viewport on desktop so it can sit on a wall screen without scrolling. Phones scroll normally.
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b px-5 py-2">
        {/* On a wall the status line leads; the name only matters while setting it up. */}
        {!fullscreen && (
          <>
            <div className="flex items-center gap-2">
              <Signal state="ok" className="size-2.5" />
              <span className="text-[17px] font-medium tracking-tight">statuswire</span>
            </div>
            <div className="hidden h-5 w-px bg-border md:block" />
          </>
        )}
        <div className="flex min-w-0 items-center gap-2.5 max-md:order-last max-md:w-full">
          {ready && <Signal state={summaryState} live={summaryState !== "ok"} />}
          <h1 className="truncate text-[15px] font-medium">{summary}</h1>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {clock && <span className="hidden pr-3 font-mono text-sm tabular-nums md:inline">{utcTime(clock)}</span>}
          {checkedAt && clock && (
            <span className="hidden pr-2 font-mono text-xs text-muted-foreground tabular-nums xl:inline">checked {ago(checkedAt, clock.getTime())}</span>
          )}
          <Button variant="ghost" size="icon" aria-label="Check again" onClick={() => refresh(sources)} disabled={loading}>
            <RefreshCwIcon className={cn("size-4", loading && "animate-spin")} strokeWidth={1.5} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={railOpen ? "Hide resolved list" : "Show resolved list"} className="max-lg:hidden" onClick={toggleRail}>
            {railOpen ? <PanelRightCloseIcon className="size-4" strokeWidth={1.5} /> : <PanelRightOpenIcon className="size-4" strokeWidth={1.5} />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={fullscreen ? "Exit full screen" : "Full screen"}
            className="max-lg:hidden"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
          >
            {fullscreen ? <MinimizeIcon className="size-4" strokeWidth={1.5} /> : <MaximizeIcon className="size-4" strokeWidth={1.5} />}
          </Button>
          {/* A wall display doesn't need editing controls; leave full screen to add services. */}
          {saved && !fullscreen && <AddDialog saved={saved} onToggle={toggle} onAddCustom={addCustom} />}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 flex-1 flex-col lg:min-w-0">
        {/* Tile wall: edge to edge, hairline seams */}
        <main ref={grid.ref} className="min-h-0 flex-1">
          {saved && sources.length === 0 ? (
            <div className="grid h-full min-h-80 place-items-center p-8 text-center">
              <div>
                <p className="font-medium">No services yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Add popular status pages, or paste any RSS or Atom feed</p>
              </div>
            </div>
          ) : (
            // Rows of tiles; a short last row stretches its tiles so there are no empty cells.
            <div
              className="grid gap-px bg-border max-lg:!grid-rows-none sm:max-lg:grid-cols-2 lg:h-full"
              style={{ gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: grid.rows }, (_, r) => (
                <div key={r} className="min-h-0 gap-px max-lg:contents lg:flex">
                  {tiles.slice(r * grid.cols, (r + 1) * grid.cols).map((s) => (
                    <Tile key={s.id} source={s} result={results[s.id]} tick={clock?.getTime() ?? now} onOpen={() => setSelected(s)} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </main>
        {ready && sources.length > 0 && (
          <section
            className="shrink-0 border-t lg:h-[var(--tlh)]"
            style={{ "--tlh": `clamp(150px, ${sources.length * 26 + 56}px, 36%)` } as React.CSSProperties}
          >
            <Timeline sources={sources} results={results} now={clock?.getTime() ?? now} onOpen={setSelected} />
          </section>
        )}
        </div>

        {/* Rail: what already happened. Scrolls on its own; drifts back to the newest after a pause. */}
        <aside className={cn("flex shrink-0 flex-col border-t bg-background lg:w-[340px] lg:border-t-0 lg:border-l", !railOpen && "lg:hidden")}>
          <div
            ref={rail.ref}
            onScroll={rail.onScroll}
            onPointerEnter={rail.hold}
            onPointerLeave={rail.release}
            className={cn("rail relative min-h-0 flex-1 overflow-y-auto px-5 py-4", rail.more && "[mask-image:linear-gradient(to_bottom,black_88%,transparent)]")}
          >
            <h2 className="mb-2 text-xs text-muted-foreground">Resolved in the last 14 days</h2>
            {!ready ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing reported</p>
            ) : (
              <ol>
                {recent.map(({ source, item }) => (
                  <li key={source.id + item.link + item.date.getTime()}>
                    <a
                      href={item.link || source.page}
                      target="_blank"
                      rel="noreferrer"
                      className="-mx-2 block rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-foreground/[0.04]"
                    >
                      <span className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium">{source.name}</span>
                        <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{utcDay(item.date)}</span>
                      </span>
                      <span className="line-clamp-1 block text-[13px] text-secondary-foreground">{item.title}</span>
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      </div>

      <DetailDialog source={selected} result={selected ? results[selected.id] : undefined} now={now} onClose={() => setSelected(null)} onRemove={remove} />
    </div>
  );
}

// ---------- 30-day strip ----------

type Day = { start: number; items: Item[]; covered: boolean };

function buildDays(items: Item[], now: number): Day[] {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const oldest = items.length ? Math.min(...items.map((i) => i.date.getTime())) : now;
  return Array.from({ length: DAYS }, (_, k) => {
    const start = today - (DAYS - 1 - k) * DAY_MS;
    return {
      start,
      items: items.filter((i) => !i.upcoming && i.date.getTime() >= start && i.date.getTime() < start + DAY_MS),
      // ponytail: feeds hold their last ~25-60 events, so days before the oldest one are "no data", not "fine"
      covered: start + DAY_MS > oldest,
    };
  });
}

function Strip({ items, now, className }: { items: Item[]; now: number; className?: string }) {
  return (
    <div className={cn("flex items-stretch gap-[2px]", className)} role="img" aria-label={`${DAYS}-day history`}>
      {buildDays(items, now).map((d) => {
        const inc = d.items.find((i) => i.kind === "incident");
        const maint = d.items.find((i) => i.kind === "maintenance");
        const tone = !d.covered
          ? "bg-tick-empty"
          : inc
            ? inc.state === "incident"
              ? "bg-sig-down"
              : "bg-sig-down/35"
            : maint
              ? "bg-sig-maint/45"
              : "bg-tick";
        const label = `${utcDay(new Date(d.start))}: ${
          !d.covered ? "feed doesn’t go back this far" : d.items.length ? d.items.map((i) => i.title).join(" · ") : "nothing reported"
        }`;
        return <span key={d.start} title={label} className={cn("min-w-[2px] flex-1 rounded-[2px]", tone)} />;
      })}
    </div>
  );
}

// ---------- shared timeline: one lane per service, so outages that hit several at once line up ----------

const TL_PAST = 7 * DAY_MS;
const TL_FUTURE = 14 * 3_600_000; // a little room after "now" for planned maintenance
const POINT_PAD = 15 * 60_000; // feeds with a single time per incident: treat it as ±15 min

type Span = { id: string; from: number; to: number };

// Stretches of time when two or more services had an incident at the same moment.
function together(spans: Span[]) {
  const edges = spans.flatMap((sp) => [{ t: sp.from, id: sp.id, d: 1 }, { t: sp.to, id: sp.id, d: -1 }]).sort((a, b) => a.t - b.t || a.d - b.d);
  const live = new Map<string, number>();
  const out: { from: number; to: number; ids: Set<string> }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const e of edges) {
    live.set(e.id, (live.get(e.id) ?? 0) + e.d);
    if (!live.get(e.id)) live.delete(e.id);
    if (live.size > 1 && !cur) cur = { from: e.t, to: e.t, ids: new Set(live.keys()) };
    else if (cur && live.size > 1) live.forEach((_, id) => cur!.ids.add(id));
    else if (cur && live.size <= 1) {
      cur.to = e.t;
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

function Timeline({
  sources,
  results,
  now,
  onOpen,
}: {
  sources: Source[];
  results: Record<string, Result>;
  now: number;
  onOpen: (s: Source) => void;
}) {
  const from = now - TL_PAST;
  const to = now + TL_FUTURE;
  const pct = (t: number) => ((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100;

  const lanes = sources.map((s) => {
    const items = (results[s.id]?.feed?.items ?? []).filter((i) => i.kind !== "notice");
    const bars = items
      .map((i) => {
        const start = i.upcoming ? i.date.getTime() : i.start.getTime();
        const end = i.upcoming ? start + 2 * 3_600_000 : (i.end?.getTime() ?? now);
        const point = !i.upcoming && end - start < 60_000;
        return { i, from: point ? start - POINT_PAD : start, to: point ? end + POINT_PAD : end };
      })
      .filter((b) => b.to >= from && b.from <= to);
    return { s, bars, open: items.some((i) => i.state === "incident" && !i.upcoming) };
  });

  const bands = together(
    lanes.flatMap(({ s, bars }) => bars.filter((b) => b.i.kind === "incident" && !b.i.upcoming).map((b) => ({ id: s.id, from: b.from, to: b.to }))),
  ).filter((b) => b.to >= from);

  const days: number[] = [];
  for (let d = Math.ceil(from / DAY_MS) * DAY_MS; d < to; d += DAY_MS) days.push(d);

  return (
    <div className="flex h-full min-h-0 flex-col px-5 pt-3 pb-4 [--lw:clamp(88px,9vw,150px)]">
      <div className="flex items-baseline gap-4 pb-2 text-[11px] text-muted-foreground">
        <h2 className="text-xs text-secondary-foreground">Last 7 days, all services</h2>
        <span className="ml-auto inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down/45" />Incident</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down" />Open</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-maint/50" />Maintenance</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-foreground/[0.08] ring-1 ring-sig-down/30" />Several at once</span>
      </div>

      <div className="relative grid min-h-0 flex-1 grid-cols-[var(--lw)_1fr]" style={{ gridTemplateRows: `16px repeat(${lanes.length}, minmax(14px, 1fr))` }}>
        {/* plot overlay: day lines, shared-outage bands, now line */}
        <div className="pointer-events-none absolute inset-y-0 right-0 left-[var(--lw)]">
          {days.map((d) => (
            <div key={d} className="absolute inset-y-0 border-l border-border" style={{ left: `${pct(d)}%` }}>
              {Math.abs(pct(d) - pct(now)) > 4 && <span className="absolute top-0 left-1.5 font-mono text-[10px] whitespace-nowrap text-muted-foreground">{utcDay(new Date(d))}</span>}
            </div>
          ))}
          {bands.map((b) => (
            <div
              key={b.from}
              title={`${b.ids.size} services at once`}
              className="absolute top-4 bottom-0 rounded-sm bg-sig-down/[0.07] ring-1 ring-sig-down/25"
              style={{ left: `${pct(b.from)}%`, width: `max(4px, ${pct(b.to) - pct(b.from)}%)` }}
            />
          ))}
          <div className="absolute inset-y-0 w-px bg-foreground/50" style={{ left: `${pct(now)}%` }}>
            <span className="absolute top-0 left-1.5 font-mono text-[10px] text-foreground">now</span>
          </div>
        </div>

        <div className="col-span-2" />
        {lanes.map(({ s, bars, open }) => (
          <div key={s.id} className="contents">
            <button
              type="button"
              onClick={() => onOpen(s)}
              className={cn("min-w-0 truncate pr-3 text-left text-[11px] xl:text-xs leading-none text-muted-foreground hover:text-foreground", open && "text-sig-down")}
            >
              {s.name}
            </button>
            <div className="relative min-h-0 border-t border-border/60">
              {bars.map(({ i, from: f, to: t }) => (
                <button
                  key={i.link + i.date.getTime()}
                  type="button"
                  onClick={() => onOpen(s)}
                  title={`${s.name}: ${i.title}\n${utcDay(i.start)} ${utcTime(i.start)}${i.end && i.end > i.start ? ` – ${utcTime(i.end)}` : ""}`}
                  className={cn(
                    "absolute top-[22%] bottom-[22%] rounded-[2px]",
                    i.upcoming
                      ? "border border-dashed border-sig-maint/70 bg-sig-maint/15"
                      : i.kind === "maintenance"
                        ? "bg-sig-maint/50"
                        : i.state === "incident"
                          ? "bg-sig-down"
                          : "bg-sig-down/45",
                  )}
                  style={{ left: `${pct(f)}%`, width: `max(3px, ${pct(t) - pct(f)}%)` }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- tile ----------
// Text scales with the tile (container query units), so 4 services or 40 both fill the screen.

const STAGES = ["Investigating", "Identified", "Monitoring", "Resolved"];
const stageOf = (phase: string) => (/identif/i.test(phase) ? 1 : /monitor|verif/i.test(phase) ? 2 : /resolv/i.test(phase) ? 3 : 0);

function dur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// Typical time to resolve for this service, from its own feed. Needs real start/end times.
function typical(items: Item[]) {
  const d = items
    .filter((i) => i.kind === "incident" && i.end && i.end.getTime() - i.start.getTime() > 60_000)
    .map((i) => i.end!.getTime() - i.start.getTime())
    .sort((a, b) => a - b);
  return d.length >= 3 ? d[d.length >> 1] : undefined;
}

function Tile({ source, result, tick, onOpen }: { source: Source; result?: Result; tick: number; onOpen: () => void }) {
  if (!result?.feed && !result?.error) {
    return (
      <div className="flex max-lg:min-h-36 min-w-0 flex-1 basis-0 flex-col justify-between gap-4 bg-background p-[clamp(12px,5cqmin,28px)] @container">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-[clamp(16px,20cqh,48px)] w-1/2" />
      </div>
    );
  }

  const feed = result.feed;
  const state = feed ? currentState(feed) : undefined;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const active = past.find((i) => i.state !== "ok");
  const lastIncident = past.find((i) => i.kind === "incident");
  const planned = feed?.items
    .filter((i) => i.upcoming && i.date.getTime() > tick)
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group relative flex max-lg:min-h-36 min-w-0 flex-1 basis-0 flex-col overflow-hidden bg-background text-left @container tile transition-colors duration-150 hover:bg-card focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        state === "incident" && "bg-sig-down/[0.06] hover:bg-sig-down/[0.09]",
        state === "maintenance" && "bg-sig-maint/[0.05]",
      )}
    >
      {state === "incident" && <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />}
      <div className="flex min-h-0 w-full flex-1 flex-col p-[clamp(12px,5cqmin,32px)]">
        <div className="flex items-center gap-[clamp(6px,2cqw,12px)]">
          {state ? (
            <Signal state={state} live={state !== "ok"} className="size-[clamp(8px,2.4cqw,14px)]" />
          ) : (
            <span className="size-2 rounded-full bg-muted-foreground/40" />
          )}
          <span className="truncate text-[clamp(15px,6.5cqw,34px)] font-medium leading-tight tracking-tight">{source.name}</span>
          {result.error && <span className="ml-auto shrink-0 font-mono text-[clamp(10px,2.8cqw,14px)] text-muted-foreground">No feed</span>}
        </div>

        <div className="mt-auto min-h-0 pt-[clamp(8px,4cqh,20px)]">
          {result.error ? (
            <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">Couldn’t read this feed</p>
          ) : active ? (
            <ActiveIncident item={active} tick={tick} usual={active.kind === "incident" ? typical(past) : undefined} />
          ) : (
            <Quiet since={lastIncident ? (lastIncident.end ?? lastIncident.date).getTime() : undefined} tick={tick} planned={planned} />
          )}
        </div>
      </div>
    </button>
  );
}

function ActiveIncident({ item, tick, usual }: { item: Item; tick: number; usual?: number }) {
  const maint = item.kind === "maintenance";
  const stage = Math.max(stageOf(item.phase), ...item.steps.map((s) => stageOf(s.phase)));
  // When each stage was first reached, from the stamped updates.
  const reached = STAGES.map((_, k) => (k === 0 ? item.start : item.steps.find((s) => stageOf(s.phase) === k)?.at));
  const elapsed = tick - item.start.getTime();
  const exact = item.steps.length > 0; // single-stamp feeds only know the latest update time

  return (
    <div className="flex flex-col gap-[clamp(6px,3cqh,16px)]">
      <p className="tile-title line-clamp-2 text-[clamp(13px,4cqw,20px)] leading-snug font-medium">{item.title}</p>

      <div className="flex items-end gap-3">
        <span className={cn("font-mono text-[clamp(22px,11cqmin,64px)] leading-none font-medium tabular-nums", maint ? "text-sig-maint" : "text-sig-down")}>
          {dur(elapsed)}
          {!exact && "+"}
        </span>
        <span className="tile-since pb-[0.2em] text-[clamp(11px,2.6cqw,14px)] leading-tight text-muted-foreground">
          {maint ? "in progress" : exact ? "and counting" : "since last update"}
          {usual && (
            <>
              <br />
              usually {dur(usual)}
            </>
          )}
        </span>
      </div>

      {!maint && (
        <ol className="tile-update grid grid-cols-4 gap-1">
          {STAGES.slice(0, 4).map((name, k) => (
            <li key={name} className="min-w-0">
              <span className={cn("block h-[clamp(3px,1cqh,6px)] rounded-full", k < stage ? "bg-sig-down/50" : k === stage ? "bg-sig-down" : "bg-tick")} />
              <span className={cn("mt-1 block truncate text-[clamp(9px,2.3cqw,12px)]", k === stage ? "text-foreground" : "text-muted-foreground")}>{name}</span>
              {exact && reached[k] && k <= stage && (
                <span className="block font-mono text-[clamp(9px,2.1cqw,11px)] text-muted-foreground tabular-nums">{utcTime(reached[k]!).replace(" UTC", "")}</span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Quiet({ since, tick, planned }: { since?: number; tick: number; planned?: Item }) {
  const q = since === undefined ? undefined : tick - since;
  const [n, unit] = q === undefined ? [] : q < DAY_MS ? [Math.max(1, Math.floor(q / 3_600_000)), q < 2 * 3_600_000 ? "hour quiet" : "hours quiet"] : [Math.floor(q / DAY_MS), q < 2 * DAY_MS ? "day quiet" : "days quiet"];
  return (
    <div>
      {n !== undefined ? (
        <p className="flex items-baseline gap-[0.35em] leading-none">
          <span className="text-[clamp(28px,16cqmin,104px)] font-medium tracking-tight tabular-nums">{n}</span>
          <span className="text-[clamp(12px,3.4cqw,18px)] text-muted-foreground">{unit}</span>
        </p>
      ) : (
        <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">No incidents in this feed</p>
      )}
      {planned && (
        <p className="tile-since mt-[clamp(6px,3cqh,14px)] flex items-center gap-2 text-[clamp(11px,2.8cqw,14px)] text-sig-maint">
          <span className="size-1.5 rounded-full bg-sig-maint" />
          Maintenance in {dur(planned.date.getTime() - tick)}
        </p>
      )}
    </div>
  );
}

// ---------- details on demand ----------

function DetailDialog({
  source,
  result,
  now,
  onClose,
  onRemove,
}: {
  source: Source | null;
  result?: Result;
  now: number;
  onClose: () => void;
  onRemove: (s: Source) => void;
}) {
  const feed = result?.feed;
  const state = feed ? currentState(feed) : undefined;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const upcoming = feed?.items.filter((i) => i.upcoming) ?? [];
  const active = past.filter((i) => i.state !== "ok");

  return (
    <Dialog open={!!source} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="sm:max-w-xl">
        {source && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5">
                {state && <Signal state={state} live={state !== "ok"} />}
                {source.name}
              </DialogTitle>
              <DialogDescription>{state ? LABEL[state] : (result?.error ?? "Loading")}</DialogDescription>
            </DialogHeader>
            <DialogPanel className="space-y-6">
              {feed && <Strip items={feed.items} now={now} className="h-8" />}

              {active.map((i) => (
                <div key={i.link + i.date.getTime()} className="rounded-xl border border-sig-down/25 bg-sig-down/[0.05] p-4">
                  <p className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-sig-down">{i.phase || LABEL[i.state]}</span>
                    <span className="font-mono text-muted-foreground tabular-nums">since {utcTime(i.date)}</span>
                  </p>
                  <p className="mt-2 font-medium">{i.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-secondary-foreground">{i.update}</p>
                </div>
              ))}

              {upcoming.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs text-muted-foreground">Planned</h3>
                  <EventList items={upcoming.slice(0, 4)} source={source} />
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs text-muted-foreground">History</h3>
                {past.length ? <EventList items={past.slice(0, 10)} source={source} /> : <p className="text-sm text-muted-foreground">No events in this feed</p>}
              </div>

              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" render={<a href={source.page || source.url} target="_blank" rel="noreferrer" />}>
                  Status page <ArrowUpRightIcon className="size-3.5" strokeWidth={1.5} />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onRemove(source)}>
                  <XIcon className="size-3.5" strokeWidth={1.5} /> Remove from wall
                </Button>
              </div>
            </DialogPanel>
          </>
        )}
      </DialogPopup>
    </Dialog>
  );
}

function EventList({ items, source }: { items: Item[]; source: Source }) {
  return (
    <ol className="space-y-1.5">
      {items.map((i) => (
        <li key={i.link + i.date.getTime()} className="grid grid-cols-[56px_8px_1fr] items-baseline gap-3 text-sm">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{utcDay(i.date)}</span>
          <Signal
            state={i.kind === "maintenance" ? "maintenance" : i.kind === "notice" ? "ok" : "incident"}
            className={cn("translate-y-[-1px]", i.state === "ok" && !i.upcoming && "opacity-40")}
          />
          <a href={i.link || source.page} target="_blank" rel="noreferrer" className="truncate text-secondary-foreground hover:text-foreground hover:underline">
            {i.title}
          </a>
        </li>
      ))}
    </ol>
  );
}

// ---------- add dialog ----------

function AddDialog({ saved, onToggle, onAddCustom }: { saved: Saved; onToggle: (id: string, on: boolean) => void; onAddCustom: (s: Source) => void }) {
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);

  const filtered = POPULAR.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(q.toLowerCase()));
  const groups = Object.entries(Object.groupBy(filtered, (p) => p.category));

  async function submitCustom(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      const u = new URL(url.trim());
      const feed = await loadFeed(u.href); // make sure it's a real feed before saving
      const label = name.trim() || feed.title.replace(/\s*[-–|].*$/, "") || u.hostname;
      onAddCustom({ id: `custom:${u.href}`, name: label, url: u.href, page: u.origin, category: "Custom" });
      toastManager.add({ title: `${label} added`, type: "success" });
      setName("");
      setUrl("");
    } catch (err) {
      toastManager.add({ title: "Couldn’t add that feed", description: err instanceof Error ? err.message : String(err), type: "error" });
    } finally {
      setChecking(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" className="ml-2" />}>
        <PlusIcon className="size-4" strokeWidth={1.5} /> <span className="max-sm:hidden">Add services</span>
      </DialogTrigger>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add services</DialogTitle>
          <DialogDescription>Pick from popular status pages or paste any RSS or Atom feed</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Tabs defaultValue="popular">
            <TabsList className="mb-4 w-full">
              <TabsTab value="popular">Popular</TabsTab>
              <TabsTab value="custom">Your own feed</TabsTab>
            </TabsList>
            <TabsPanel value="popular" className="space-y-5">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.5} />
                <Input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="[&_input]:pl-9" />
              </div>
              {groups.map(([cat, items]) => (
                <div key={cat}>
                  <p className="mb-1 text-xs text-muted-foreground">{cat}</p>
                  <ul>
                    {items!.map((p) => (
                      <li key={p.id}>
                        <label className="-mx-2 flex h-9 cursor-pointer items-center justify-between rounded-lg px-2 text-sm transition-colors duration-150 hover:bg-foreground/[0.04]">
                          {p.name}
                          <Switch checked={saved.ids.includes(p.id)} onCheckedChange={(on) => onToggle(p.id, on)} />
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {groups.length === 0 && <p className="text-sm text-muted-foreground">No match. Try the Your own feed tab.</p>}
            </TabsPanel>
            <TabsPanel value="custom">
              <form onSubmit={submitCustom} className="space-y-3">
                <Input placeholder="Feed URL" value={url} onChange={(e) => setUrl(e.target.value)} required type="url" />
                <Input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Most status pages publish one at <code className="font-mono text-foreground">/history.rss</code>,{" "}
                  <code className="font-mono text-foreground">/feed.rss</code> or <code className="font-mono text-foreground">/history.atom</code>
                </p>
                <Button type="submit" disabled={checking} className="w-full">
                  {checking ? "Checking feed…" : "Add feed"}
                </Button>
              </form>
            </TabsPanel>
          </Tabs>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
