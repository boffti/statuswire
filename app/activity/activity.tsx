"use client";

// One incident log across the services on a wall, drawn the way the wall draws: swimlanes on top (one per service, across
// the chosen period), and the log below (open now, upcoming maintenance, then the past by day). Filtered by wall, service,
// kind and date. Hovering a bar or a log cell lights up the other; clicking either opens that service's detail view on the wall.
// Reads: this browser's walls, and each service exactly as the wall reads it (its own page; with NEXT_PUBLIC_FEEDS_URL
// set, current.json, and a vendor's 30-day file only where the wall would use it). Stores: which wall the wall page
// shows, when an event is opened. Sends: nothing the wall does not already send.
import { ActivityIcon, LayoutGridIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ago, barTone, DAY_MS, dur, Hint, Logo, utcDay, utcTime } from "@/components/wall";
import { activity, ALL, byDay, type Entry, type Filters, isMaintenance, type Kind, span, view } from "@/lib/activity";
import { POPULAR, type Source } from "@/lib/feeds";
import { loadHistory, loadSeeds } from "@/lib/live";
import { feedReader } from "@/lib/adapters";
import { type Feed, type Item, loadFeed } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { inOrder } from "@/lib/wall";
import { change, currentWall, onWalls, open, wallsSnapshot, type Walls } from "@/lib/walls";

const KINDS = [
  { value: "all", label: "All kinds" },
  { value: "incident", label: "Incidents" },
  { value: "maintenance", label: "Maintenance" },
];
const DAYS = [
  { value: "1", label: "Past 24 hours" },
  { value: "7", label: "Past 7 days" },
  { value: "30", label: "Past 30 days" },
];
const HOUR_MS = 3_600_000;

// One service, read the way the wall reads it, so the log holds what its detail view holds. A page that refuses
// browsers comes from the feed service's 30 days; a page that fails falls back to those, then to the snapshot alone.
// `partial`: only the snapshot's open, planned and last events, not the history.
type Read = { feed: Feed; partial?: boolean } | { error: string };
async function read(s: Source, seeds: Promise<Record<string, Feed>>): Promise<Read> {
  const theirs = async () => loadHistory(s.id, (await seeds)[s.id]);
  try {
    return { feed: (s.relay && (await theirs())) || (await loadFeed(s.url, s.relay, feedReader(s.via, s.page))) };
  } catch (e) {
    const feed = await theirs();
    if (feed) return { feed };
    const seed = (await seeds)[s.id];
    return seed ? { feed: seed, partial: true } : { error: e instanceof Error ? e.message : "Could not be read" };
  }
}

const idOf = (e: Entry) => `${e.source.id}|${e.item.link}|${e.item.title}|${e.item.start.getTime()}`;
// What a bar and a log cell share: which one is hovered, so the other lights up, and what a click does.
type Link2 = { hot: string | null; setHot: (id: string | null) => void; onOpen: (s: Source) => void };

export function Activity() {
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => null);
  const walls = useMemo<Walls | null>(() => (raw ? (JSON.parse(raw) as Walls) : null), [raw]);
  // The current wall, as everywhere else: the header's wall menu (components/app-shell.tsx) switches it.
  const wall = walls && currentWall(walls);
  const [f, setF] = useState<Filters>(ALL);
  const set = (next: Partial<Filters>) => setF((x) => ({ ...x, ...next }));
  const [hot, setHot] = useState<string | null>(null);

  const sources = useMemo<Source[]>(() => (wall ? inOrder([...POPULAR.filter((p) => wall.ids.includes(p.id)), ...wall.custom], wall.order) : []), [wall]);
  const key = sources.map((s) => s.id).join("\n");

  // Read once per wall shown. ponytail: no refresh while the page stays open; the wall is the live view. Add the wall's
  // two-minute refresh here if people keep this page open.
  // Reads are kept with the wall they were made for, so another wall's never show while this one's arrive.
  const [got, setGot] = useState<{ key: string; now: number; reads: Record<string, Read> }>({ key: "", now: 0, reads: {} });
  const reads = useMemo(() => (got.key === key ? got.reads : {}), [got, key]);
  const now = got.now;
  useEffect(() => {
    if (!sources.length) return;
    let gone = false;
    const at = Date.now();
    const seeds = loadSeeds().then((x) => x.feeds);
    for (const s of sources) read(s, seeds).then((r) => !gone && setGot((x) => ({ key, now: at, reads: { ...(x.key === key ? x.reads : {}), [s.id]: r } })));
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the services; `sources` is rebuilt on every storage event
  }, [key]);

  const items = useMemo(() => Object.fromEntries(Object.entries(reads).flatMap(([id, r]) => ("feed" in r ? [[id, r.feed.items]] : []))), [reads]);
  const log = useMemo(() => activity(sources, items, f, now), [sources, items, f, now]);
  const waiting = sources.filter((s) => !reads[s.id]).length;
  const unread = sources.filter((s) => reads[s.id] && "error" in reads[s.id]);
  const partial = sources.filter((s) => { const r = reads[s.id]; return r && "partial" in r && r.partial; });
  const vendor = sources.some((s) => s.id === f.vendor) ? f.vendor : "all";
  const filtered = vendor !== "all" || f.kind !== "all" || f.days !== ALL.days;
  const total = log.open.length + log.upcoming.length + log.past.length;
  const period = DAYS.find((d) => d.value === String(f.days))!.label;

  // Opening an event shows that service on the wall this log is for: that wall becomes the one the wall page shows.
  const router = useRouter();
  const openOnWall = (s: Source) => {
    if (wall) change((x) => open(x, wall.id));
    router.push(`/?service=${encodeURIComponent(s.id)}`);
  };
  const link: Link2 = { hot, setHot, onOpen: openOnWall };

  if (!walls || !wall) return <Loading />;

  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-10 max-sm:px-4">
      <p className="pt-5 text-sm text-pretty text-muted-foreground">
        Incidents and maintenance for the <span className="font-mono text-foreground tabular-nums">{sources.length}</span> {sources.length === 1 ? "service" : "services"} on{" "}
        <Link href="/" className="text-foreground underline-offset-4 hover:underline">
          {wall.name.trim() || "Untitled wall"}
        </Link>
        , as their own status pages report them.
      </p>

      <div className="sticky top-0 z-20 -mx-5 mb-5 flex flex-wrap gap-2 border-b bg-background px-5 py-3 max-sm:-mx-4 max-sm:px-4">
        <Select items={[{ value: "all", label: "All services" }, ...sources.map((s) => ({ value: s.id, label: s.name }))]} value={vendor} onValueChange={(v) => set({ vendor: v ?? "all" })} disabled={!sources.length}>
          <SelectTrigger aria-label="Service" className="w-44 max-sm:w-[calc(50%-4px)]">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="all">All services</SelectItem>
            {sources.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                <span className="flex items-center gap-2">
                  <Logo source={s} small /> {s.name}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Select items={KINDS} value={f.kind} onValueChange={(v) => set({ kind: (v ?? "all") as Kind })} disabled={!sources.length}>
          <SelectTrigger aria-label="Kind" className="w-36 max-sm:w-[calc(50%-4px)]">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {KINDS.map((k) => (
              <SelectItem key={k.value} value={k.value}>
                {k.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Select items={DAYS} value={String(f.days)} onValueChange={(v) => set({ days: Number(v ?? ALL.days) })} disabled={!sources.length}>
          <SelectTrigger aria-label="Period" className="w-40 max-sm:w-[calc(50%-4px)]">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {DAYS.map((d) => (
              <SelectItem key={d.value} value={d.value}>
                {d.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>

      {!sources.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutGridIcon strokeWidth={1.5} />
            </EmptyMedia>
            <EmptyTitle className="text-base font-medium">This wall has no services</EmptyTitle>
            <EmptyDescription>Add the services you depend on, and their incidents and maintenance show up here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" render={<Link href="/catalog" />}>
              Browse the catalog
            </Button>
          </EmptyContent>
        </Empty>
      ) : waiting === sources.length ? (
        <Rows />
      ) : (
        <div className="flex flex-col gap-6">
          {(waiting > 0 || unread.length > 0 || partial.length > 0) && (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              {waiting > 0 && (
                <p className="flex items-center gap-2">
                  <Spinner className="size-3.5" /> Reading {waiting} more {waiting === 1 ? "service" : "services"}
                </p>
              )}
              {unread.length > 0 && <p>Could not be read just now: {unread.map((s) => s.name).join(", ")}.</p>}
              {partial.length > 0 && <p>Only what is open and the last incident for: {partial.map((s) => s.name).join(", ")}.</p>}
            </div>
          )}

          <Lanes sources={sources.filter((s) => vendor === "all" || s.id === vendor)} reads={reads} entries={[...log.open, ...log.upcoming, ...log.past]} upcoming={log.upcoming} days={f.days} now={now} link={link} />

          {total === 0 && !waiting ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ActivityIcon strokeWidth={1.5} />
                </EmptyMedia>
                <EmptyTitle className="text-base font-medium">{filtered ? "Nothing matches these filters" : "Nothing to report"}</EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? "No incident or maintenance fits the service, kind and period chosen."
                    : `No service on this wall that could be read has anything open, planned, or finished in the ${period.toLowerCase()}.`}
                </EmptyDescription>
              </EmptyHeader>
              {filtered && (
                <EmptyContent>
                  <Button variant="outline" size="sm" onClick={() => setF(ALL)}>
                    Clear filters
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          ) : (
            // One box of hairline-separated cells, like the wall's tiles: group and day headers are cells too.
            <div className="flex flex-col gap-px border bg-border">
              <Group title="Open now" entries={log.open} now={now} link={link} />
              <Group title="Upcoming maintenance" entries={log.upcoming} now={now} link={link} />
              {log.past.length > 0 && <Head title={period} count={log.past.length} />}
              {byDay(log.past).map(([day, es]) => (
                <Group key={day} day={day} entries={es} now={now} link={link} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- swimlanes ----------

// Gridlines and labels for the range: daily over a week or a month, every six hours over a day.
function marks(from: number, to: number, days: number) {
  const step = days > 1 ? DAY_MS : 6 * HOUR_MS;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t < to; t += step) out.push(t);
  return { cells: out, labelEvery: days === 30 ? 7 : 1 };
}

function Lanes({ sources, reads, entries, upcoming, days, now, link }: { sources: Source[]; reads: Record<string, Read>; entries: Entry[]; upcoming: Entry[]; days: number; now: number; link: Link2 }) {
  const range = view(days, upcoming, now);
  const pct = (t: number) => ((Math.min(Math.max(t, range.from), range.to) - range.from) / (range.to - range.from)) * 100;
  const { cells, labelEvery } = marks(range.from, range.to, days);
  const edges = [range.from, ...cells, range.to];
  const nowAt = pct(now);
  // Labels count back from today, so today's (or this hour's) is always one of them; none too near now or the right edge.
  const labels = cells.filter((_, k) => (cells.length - 1 - k) % labelEvery === 0 && Math.abs(pct(cells[k]) - nowAt) > 12 && pct(cells[k]) < 92);

  return (
    // Clipped sideways: a label near an edge must never make a phone scroll.
    <section aria-label="Timeline" className="flex flex-col gap-px overflow-x-clip border bg-border">
      <div className="flex bg-background px-3 pt-2 pb-1">
        <span className="mr-3 w-36 shrink-0 text-[11px] text-muted-foreground max-sm:hidden">{sources.length === 1 ? "Service" : `${sources.length} services`}</span>
        <div className="relative h-4 flex-1 font-mono text-[10px] text-muted-foreground tabular-nums">
          {labels.map((t) => (
            // A phone's narrow strip has room for fewer labels: the one nearest "now" goes.
            <span key={t} className={cn("absolute top-0 border-l border-border pl-1 whitespace-nowrap", nowAt - pct(t) < 25 && "max-sm:hidden")} style={{ left: `${pct(t)}%` }}>
              {days > 1 ? utcDay(new Date(t)) : utcTime(new Date(t)).replace(" UTC", "")}
            </span>
          ))}
          <span className="absolute top-0 -translate-x-full pr-1 text-foreground" style={{ left: `${nowAt}%` }}>
            now
          </span>
        </div>
      </div>
      {sources.map((s) => {
        const r = reads[s.id];
        const oldest = r && "feed" in r && r.feed.items.length ? Math.min(...r.feed.items.map((i) => i.date.getTime())) : now;
        const mine = entries.filter((e) => e.source.id === s.id);
        return (
          <div key={s.id} className="flex items-center gap-x-3 gap-y-1.5 bg-background px-3 py-2.5 max-sm:flex-col max-sm:items-stretch">
            <span className="flex w-36 min-w-0 shrink-0 items-center gap-2 text-[13px] max-sm:w-full">
              <Logo source={s} small />
              <span className="truncate">{s.name}</span>
              {mine.length > 0 && <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{mine.length}</span>}
            </span>
            <div className="relative h-5 min-w-0 max-sm:w-full sm:flex-1">
              {/* The wall's tick strip: one tick per day (or six hours), faint where the feed holds nothing that old or it is still to come. */}
              {edges.slice(0, -1).map((t, k) => (
                <span
                  key={t}
                  className={cn("absolute inset-y-0 rounded-[2px]", t + 1 >= now || edges[k + 1] <= oldest ? "bg-tick-empty" : "bg-tick")}
                  style={{ left: `${pct(t)}%`, width: `calc(${pct(edges[k + 1]) - pct(t)}% - 2px)` }}
                />
              ))}
              {!r ? (
                <Skeleton className="absolute inset-y-1 left-0 w-full" />
              ) : "error" in r ? (
                <span className="absolute inset-0 flex items-center px-2 text-[11px] text-muted-foreground">Could not be read just now</span>
              ) : (
                // Longest first, so shorter bars are drawn on top of them and win the hover.
                mine
                  .map((e) => ({ e, ...span(e.item, now) }))
                  .sort((a, b) => b.to - b.from - (a.to - a.from))
                  .map(({ e, from, to }) => <Bar key={idOf(e)} entry={e} now={now} link={link} style={{ left: `${pct(from)}%`, width: `max(3px, ${pct(to) - pct(from)}%)` }} />)
              )}
              <span className="pointer-events-none absolute -inset-y-1 w-px bg-foreground/50" style={{ left: `${nowAt}%` }} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

// Maintenance is a hatched blue block, so it never reads as an outage; planned work is fainter than work under way.
const HATCH = "border border-sig-maint/70 bg-[repeating-linear-gradient(135deg,var(--sig-maint)_0_1.5px,transparent_1.5px_5px)]";
const tone = (i: Item) => (isMaintenance(i) ? cn(HATCH, (i.upcoming || i.state === "ok") && "opacity-55") : barTone(i));

function Bar({ entry, now, link, style }: { entry: Entry; now: number; link: Link2; style: React.CSSProperties }) {
  const id = idOf(entry);
  const on = link.hot === id;
  return (
    <Hint
      className="w-80 gap-2 p-3.5"
      render={
        <button
          type="button"
          aria-label={`${entry.source.name}: ${entry.item.title}`}
          onClick={() => link.onOpen(entry.source)}
          onPointerEnter={() => link.setHot(id)}
          onPointerLeave={() => link.setHot(null)}
          onFocus={() => link.setHot(id)}
          onBlur={() => link.setHot(null)}
          className={cn(
            "absolute inset-y-[3px] rounded-[2px] outline-none transition-[filter,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring",
            tone(entry.item),
            on && "z-10 ring-2 ring-foreground/70 ring-offset-1 ring-offset-background brightness-125",
          )}
          style={style}
        />
      }
    >
      <Card entry={entry} now={now} />
    </Hint>
  );
}

// ---------- the log ----------

function Head({ title, count, mono }: { title: string; count: number; mono?: boolean }) {
  return (
    <h2 className={cn("flex items-baseline gap-2 bg-card px-3.5 py-1.5", mono ? "font-mono text-[11px] text-muted-foreground tabular-nums" : "text-xs font-medium text-secondary-foreground")}>
      {title} <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{count}</span>
    </h2>
  );
}

function Group({ title, day, entries, now, link }: { title?: string; day?: number; entries: Entry[]; now: number; link: Link2 }) {
  if (!entries.length) return null;
  return (
    <>
      {day !== undefined ? <Head title={utcDay(new Date(day))} count={entries.length} mono /> : <Head title={title!} count={entries.length} />}
      {entries.map((e) => (
        <Row key={idOf(e)} entry={e} now={now} link={link} byDay={day !== undefined} />
      ))}
    </>
  );
}

const label = (i: Item) =>
  i.upcoming ? "Planned maintenance" : isMaintenance(i) ? (i.state === "ok" ? "Maintenance, completed" : "Maintenance under way") : i.state === "ok" ? "Resolved incident" : "Open incident";
const dot = (i: Item) => (isMaintenance(i) ? "bg-sig-maint" : i.state === "incident" ? "bg-sig-down" : "bg-muted-foreground/50");
// A planned event is due at `date`; everything else began at `start`.
const begins = (i: Item) => (i.upcoming ? i.date : i.start);

function Row({ entry, now, link, byDay }: { entry: Entry; now: number; link: Link2; byDay: boolean }) {
  const { source, item: i } = entry;
  const id = idOf(entry);
  const span = i.end ? i.end.getTime() - i.start.getTime() : 0;
  // Feeds with a single time per incident cannot say how long it ran, so no length is claimed for them.
  const length = i.upcoming ? "" : span > 60_000 ? `lasted ${dur(span)}` : i.state !== "ok" ? `${dur(now - i.start.getTime())} so far` : "";
  const when = i.upcoming || i.state !== "ok" ? begins(i) : (i.end ?? i.date);
  return (
    <Hint
      className="w-80 gap-2 p-3.5"
      render={
        <button
          type="button"
          onClick={() => link.onOpen(source)}
          onPointerEnter={() => link.setHot(id)}
          onPointerLeave={() => link.setHot(null)}
          onFocus={() => link.setHot(id)}
          onBlur={() => link.setHot(null)}
          className={cn(
            "flex w-full items-start gap-3 bg-background px-3.5 py-3 text-left transition-colors duration-150 outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            link.hot === id && "bg-card shadow-[inset_2px_0_0_var(--foreground)]",
          )}
        >
          <span className="mt-px">
            <Logo source={source} small />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-baseline gap-2 text-[13px]">
              <span className="shrink-0 font-medium">{source.name}</span>
              {/* Under a day's header the time of day says more than "3 days ago". */}
              <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{byDay ? utcTime(when) : ago(when, now)}</span>
            </span>
            <span className="line-clamp-2 text-[13px] leading-snug text-secondary-foreground">{i.title}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className={cn("size-1.5 shrink-0 rounded-full", dot(i))} />
              {label(i)}
              {length && <span className="font-mono tabular-nums">· {length}</span>}
            </span>
          </span>
        </button>
      }
    >
      <Card entry={entry} now={now} />
    </Hint>
  );
}

// The hover card, the same for a bar and for its log cell.
function Card({ entry: { source, item: i } }: { entry: Entry; now: number }) {
  const from = begins(i);
  const span = i.end ? i.end.getTime() - i.start.getTime() : 0;
  return (
    <>
      <div className="flex items-center gap-2 text-xs">
        <Logo source={source} small />
        <span className="font-medium">{source.name}</span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", dot(i))} />
          {label(i)}
        </span>
      </div>
      <p className="text-[13px] leading-snug font-medium">{i.title}</p>
      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
        {utcDay(from)} {utcTime(from)}
        {i.end && span > 60_000 && ` to ${utcDay(i.end) === utcDay(i.start) ? "" : `${utcDay(i.end)} `}${utcTime(i.end)}`}
        {i.phase && ` · ${i.phase}`}
      </p>
      {i.update && <p className="line-clamp-4 text-xs leading-relaxed text-secondary-foreground">{i.update}</p>}
      <p className="border-t pt-2 text-[11px] text-muted-foreground">Click to see everything from {source.name} on the wall</p>
    </>
  );
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-5xl px-5 pt-5 max-sm:px-4">
      <Skeleton className="h-4 w-72 max-w-full" />
      <div className="mt-6">
        <Rows />
      </div>
    </div>
  );
}

function Rows() {
  return (
    <div aria-label="Loading" className="flex flex-col gap-px border bg-border">
      {Array.from({ length: 5 }, (_, n) => (
        <div key={n} className="flex items-center gap-3 bg-background px-3.5 py-3.5">
          <Skeleton className="size-[18px] rounded" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}
