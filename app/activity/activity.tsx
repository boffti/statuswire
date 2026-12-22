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
import { idOf, Lanes, type Link2, type Read, Row } from "@/components/lanes";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Logo, utcDay } from "@/components/wall";
import { activity, ALL, byDay, type Entry, type Filters, type Kind } from "@/lib/activity";
import { POPULAR, type Source } from "@/lib/feeds";
import { loadHistory, loadSeeds } from "@/lib/live";
import { feedReader } from "@/lib/adapters";
import { type Feed, loadFeed } from "@/lib/parse";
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

// One service, read the way the wall reads it, so the log holds what its detail view holds. A page that refuses
// browsers comes from the feed service's 30 days; a page that fails falls back to those, then to the snapshot alone.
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
  const link: Link2 = { hot, setHot, onOpen: openOnWall, hint: (s) => `Click to see everything from ${s.name} on the wall` };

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
