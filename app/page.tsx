"use client";

import { ArrowUpRightIcon, MaximizeIcon, MinimizeIcon, PlusIcon, RefreshCwIcon, SearchIcon, XIcon } from "lucide-react";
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
        <div className="flex items-center gap-2">
          <Signal state="ok" className="size-2.5" />
          <span className="text-[17px] font-medium tracking-tight">statuswire</span>
        </div>
        <div className="hidden h-5 w-px bg-border md:block" />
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
          <Button
            variant="ghost"
            size="icon"
            aria-label={fullscreen ? "Exit full screen" : "Full screen"}
            className="max-lg:hidden"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
          >
            {fullscreen ? <MinimizeIcon className="size-4" strokeWidth={1.5} /> : <MaximizeIcon className="size-4" strokeWidth={1.5} />}
          </Button>
          {saved && <AddDialog saved={saved} onToggle={toggle} onAddCustom={addCustom} />}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Tile wall: edge to edge, hairline seams */}
        <main ref={grid.ref} className="min-h-0 flex-1 lg:min-w-0">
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
                    <Tile key={s.id} source={s} result={results[s.id]} now={now} onOpen={() => setSelected(s)} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </main>

        {/* Rail: what already happened. Scrolls on its own; drifts back to the newest after a pause. */}
        <aside className="flex shrink-0 flex-col border-t bg-background lg:w-[340px] lg:border-t-0 lg:border-l">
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
          <Legend />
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

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 border-t px-5 py-3 text-[11px] text-muted-foreground">
      <span className="w-full">Tiles show the last {DAYS} days, today on the right</span>
      {[
        ["bg-tick", "Quiet"],
        ["bg-sig-down/35", "Incident"],
        ["bg-sig-down", "Open"],
        ["bg-sig-maint/45", "Maintenance"],
        ["bg-tick-empty", "No data"],
      ].map(([c, l]) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <span className={cn("h-2.5 w-1 rounded-[1px]", c)} />
          {l}
        </span>
      ))}
    </div>
  );
}

// ---------- tile ----------
// Text and strip scale with the tile (container query units), so 4 services or 40 both fill the screen.

function Tile({ source, result, now, onOpen }: { source: Source; result?: Result; now: number; onOpen: () => void }) {
  if (!result?.feed && !result?.error) {
    return (
      <div className="flex max-lg:min-h-36 min-w-0 flex-1 basis-0 flex-col justify-between gap-4 bg-background p-[clamp(12px,5cqmin,28px)] @container">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-[clamp(10px,12cqh,32px)] w-full" />
      </div>
    );
  }

  const feed = result.feed;
  const state = feed ? currentState(feed) : undefined;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const active = past.find((i) => i.state !== "ok");
  const lastIncident = past.find((i) => i.kind === "incident");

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
          <span
            className={cn(
              "ml-auto shrink-0 font-mono text-[clamp(10px,2.8cqw,14px)] text-muted-foreground",
              state === "incident" && "text-sig-down",
              state === "maintenance" && "text-sig-maint",
            )}
          >
            {state ? active?.phase || LABEL[state] : "No feed"}
          </span>
        </div>

        <div className="mt-[clamp(8px,4cqh,20px)] min-h-0 flex-1 overflow-hidden">
          {result.error ? (
            <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">Couldn’t read this feed</p>
          ) : active ? (
            <>
              <p className="tile-title line-clamp-2 text-[clamp(13px,4cqw,20px)] font-medium leading-snug">{active.title}</p>
              <p className="tile-since mt-1 font-mono text-[clamp(10px,2.6cqw,13px)] text-muted-foreground tabular-nums">since {utcTime(active.date)}</p>
              <p className="tile-update mt-2 line-clamp-3 text-[clamp(12px,3cqw,15px)] leading-relaxed text-secondary-foreground">{active.update}</p>
            </>
          ) : (
            <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">
              {lastIncident ? `Last incident ${ago(lastIncident.date, now)}` : "No incidents in this feed"}
            </p>
          )}
        </div>

        {feed && <Strip items={feed.items} now={now} className="mt-3 h-6 shrink-0 lg:h-[clamp(10px,11cqh,36px)]" />}
      </div>
    </button>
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
