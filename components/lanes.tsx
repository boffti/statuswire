"use client";

// The activity swimlanes: one lane per service across a period, a bar per incident or maintenance, a "now" line, and
// planned work past it. With them the log's row and the hover card both share: hovering a bar or a row lights up the
// other. Drawn by app/activity and by the landing page (site/components/activity.tsx), which say what a click does.
import { Skeleton } from "@/components/ui/skeleton";
import { ago, barTone, DAY_MS, dur, Hint, Logo, utcDay, utcTime } from "@/components/wall";
import { type Entry, isMaintenance, span, view } from "@/lib/activity";
import type { Source } from "@/lib/feeds";
import type { Feed, Item } from "@/lib/parse";
import { cn } from "@/lib/utils";

const HOUR_MS = 3_600_000;

// `partial`: only the snapshot's open, planned and last events, not the history.
export type Read = { feed: Feed; partial?: boolean } | { error: string };

export const idOf = (e: Entry) => `${e.source.id}|${e.item.link}|${e.item.title}|${e.item.start.getTime()}`;
// What a bar and a log cell share: which one is hovered, so the other lights up, and what a click does, said on
// the card's last line by `hint`.
export type Link2 = { hot: string | null; setHot: (id: string | null) => void; onOpen: (s: Source) => void; hint: (s: Source) => string };

// ---------- swimlanes ----------

// Gridlines and labels for the range: daily over a week or a month, every six hours over a day.
function marks(from: number, to: number, days: number) {
  const step = days > 1 ? DAY_MS : 6 * HOUR_MS;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t < to; t += step) out.push(t);
  return { cells: out, labelEvery: days === 30 ? 7 : 1 };
}

export function Lanes({ sources, reads, entries, upcoming, days, now, link }: { sources: Source[]; reads: Record<string, Read>; entries: Entry[]; upcoming: Entry[]; days: number; now: number; link: Link2 }) {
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
                  .map(({ e, from, to }) => <Bar key={idOf(e)} entry={e} link={link} style={{ left: `${pct(from)}%`, width: `max(3px, ${pct(to) - pct(from)}%)` }} />)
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
export const HATCH = "border border-sig-maint/70 bg-[repeating-linear-gradient(135deg,var(--sig-maint)_0_1.5px,transparent_1.5px_5px)]";
const tone = (i: Item) => (isMaintenance(i) ? cn(HATCH, (i.upcoming || i.state === "ok") && "opacity-55") : barTone(i));

function Bar({ entry, link, style }: { entry: Entry; link: Link2; style: React.CSSProperties }) {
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
      <Card entry={entry} link={link} />
    </Hint>
  );
}

// ---------- the log's row and the hover card ----------

const label = (i: Item) =>
  i.upcoming ? "Planned maintenance" : isMaintenance(i) ? (i.state === "ok" ? "Maintenance, completed" : "Maintenance under way") : i.state === "ok" ? "Resolved incident" : "Open incident";
const dot = (i: Item) => (isMaintenance(i) ? "bg-sig-maint" : i.state === "incident" ? "bg-sig-down" : "bg-muted-foreground/50");
// A planned event is due at `date`; everything else began at `start`.
const begins = (i: Item) => (i.upcoming ? i.date : i.start);

export function Row({ entry, now, link, byDay }: { entry: Entry; now: number; link: Link2; byDay: boolean }) {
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
      <Card entry={entry} link={link} />
    </Hint>
  );
}

// The hover card, the same for a bar and for its log cell.
function Card({ entry: { source, item: i }, link }: { entry: Entry; link: Link2 }) {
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
      <p className="border-t pt-2 text-[11px] text-muted-foreground">{link.hint(source)}</p>
    </>
  );
}
