"use client";

// The wall on a phone: one screen, no scrolling, on a normal day. Open incidents get a card each at the top; every other
// service shares a grid that fills the rest exactly, saying as much as its cells have room for (lib/phone.ts).
// Tapping anything opens the same detail view as on a desktop.
import { useEffect, useLayoutEffect, useState } from "react";
import { Sheet, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { Source } from "@/lib/feeds";
import { chipHeight, hotRows, MORE_H, phoneGrid, quietOrder, type Level } from "@/lib/phone";
import { justResolved, openIncidents, quietFor, wallState } from "@/lib/wall";
import { COOL, dur, DAY_MS, HOT, Hint, NamedBy, type Named, type Result, Signal, STAGES, stageOf } from "@/components/wall";
import { cn } from "@/lib/utils";
import { failedEarly, logoUrl } from "@/lib/logo";

// Below Tailwind's `sm`. Tablets keep the scrolling layout; 1024px and up is the desktop wall.
export function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const m = matchMedia("(width < 40rem)");
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

function useSize() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size] as const;
}

// ---------- what a quiet cell says ----------

type Kind = "ok" | "maintenance" | "long" | "unread" | "loading";
type Look = { kind: Kind; n?: string; unit?: string; note: string; says: string; fresh?: boolean; last?: string };

function look(result: Result | undefined, tick: number): Look {
  const feed = result?.feed;
  if (!feed) return result?.error ? { kind: "unread", note: "no feed", says: "The feed could not be read" } : { kind: "loading", note: "", says: "Checking" };
  const past = feed.items.filter((i) => !i.upcoming);
  const shown = wallState(past, tick);
  if (shown === "long" || shown === "incident") {
    const item = [...openIncidents(past, tick).fresh, ...openIncidents(past, tick).long][0];
    const days = Math.floor((tick - item.start.getTime()) / DAY_MS);
    return { kind: "long", n: String(days), unit: days === 1 ? "day open" : "days open", note: `${days}d open`, says: `Long-running incident, open ${days} days`, last: item.title };
  }
  if (shown === "maintenance") {
    const m = past.find((i) => i.state === "maintenance")!;
    return { kind: "maintenance", n: dur(tick - m.start.getTime()), unit: "maintenance", note: `maint ${dur(tick - m.start.getTime())}`, says: `Planned maintenance under way: ${m.title}`, last: m.title };
  }
  const closed = justResolved(past, tick);
  if (closed) {
    const ago = closed.ago < 60_000 ? "just now" : `${dur(closed.ago)} ago`;
    return { kind: "ok", n: closed.ago < 60_000 ? "now" : dur(closed.ago), unit: "since resolved", note: `resolved ${ago}`, says: `Resolved ${ago}`, fresh: true, last: closed.item.title };
  }
  const last = past.find((i) => i.kind === "incident" && i.state === "ok");
  if (!last) return { kind: "ok", note: "", says: "No incidents on record" };
  const [n, unit] = quietFor(tick - (last.end ?? last.date).getTime());
  return { kind: "ok", n: String(n), unit: `${unit} quiet`, note: `${n}${unit[0]} quiet`, says: `Quiet for ${n} ${unit}`, last: last.title };
}

// Only a service that is not fine carries a mark, and never by colour alone: a diamond for maintenance, a triangle for
// an incident left open for days, a hollow ring for a feed that could not be read. All sit in the same 10px box.
const marked = (k: Kind) => k === "maintenance" || k === "long" || k === "unread";
const tone = (k: Kind) => (k === "maintenance" ? "text-sig-maint" : k === "long" ? "text-sig-down" : k === "unread" ? "text-muted-foreground" : "");

function Mark({ kind, className }: { kind: Kind; className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-2.5 shrink-0 place-items-center", className)}>
      <span
        className={cn(
          "block",
          kind === "maintenance" && "size-2 rotate-45 rounded-[1px] bg-sig-maint",
          kind === "long" && "size-2.5 bg-sig-down [clip-path:polygon(50%_0,100%_100%,0_100%)]",
          kind === "unread" && "size-2 rounded-full border-[1.5px] border-muted-foreground",
        )}
      />
    </span>
  );
}

// The mark pinned to a chip's corner, on a disc of page colour so it reads over any logo.
const Badge = ({ kind }: { kind: Kind }) =>
  marked(kind) ? (
    <span className="absolute -top-1.5 -right-1.5 grid size-[18px] place-items-center rounded-full bg-background">
      <Mark kind={kind} />
    </span>
  ) : null;

const letters = (name: string) => {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] ?? "?").slice(0, 2)).replace(/^(.)(.?)$/, (_, a, b) => a.toUpperCase() + b.toLowerCase());
};

// The vendor's logo on a rounded chip, or two letters on a neutral one when there is no logo: no feed service, a custom
// feed, or a logo that fails to load (the feed service answers 404 for a vendor without one). In dark mode the chip is a
// soft grey, not white.
function Chip({ source, size, dim }: { source: Source; size: number; dim?: boolean }) {
  const [bad, setBad] = useState(false);
  const src = logoUrl(source);
  const none = bad || !src;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden",
        none ? "bg-foreground/[0.07] text-foreground/60 dark:bg-foreground/[0.1]" : "bg-white ring-1 ring-black/[0.06] ring-inset dark:bg-[#dcdce0] dark:ring-0",
        dim && "opacity-40 grayscale",
      )}
    >
      {none ? (
        <span className="font-medium tracking-tight" style={{ fontSize: Math.max(9, Math.round(size * 0.36)) }}>
          {letters(source.name)}
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          style={{ width: Math.round(size * 0.6), height: Math.round(size * 0.6) }}
          ref={(img) => {
            if (failedEarly(img)) setBad(true); // see failedEarly: an error before hydration never reaches onError
          }}
          onError={() => setBad(true)}
        />
      )}
    </span>
  );
}

const CELL = "relative flex min-w-0 overflow-hidden text-left transition-colors duration-150 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const TINT: Partial<Record<Kind, string>> = { maintenance: COOL, long: "bg-linear-to-b from-sig-down/[0.08] to-transparent to-55%" };
// Roughly how wide a line of 13px Geist is, so a title is shown only where it fits whole.
const fits = (text: string, room: number) => text.length * 6.6 <= room;

type CellProps = { source: Source; l: Look; w: number; h: number; onOpen: () => void };

// C. A small desktop tile: logo and name on top, how long it has been quiet in large figures below. When the tile is
// tall enough, the last thing the vendor said sits in the space between, if it fits on one line.
function Tile({ source, l, w, h, onOpen }: CellProps) {
  const roomy = w >= 150;
  const pad = roomy ? 16 : w >= 110 ? 12 : 8;
  const chip = roomy ? 20 : 16;
  const fs = Math.round(Math.max(22, Math.min(44, (h - 48) * 0.8, w * 0.3)));
  const padY = Math.min(pad, Math.floor((h - chip - fs - 8) / 2)); // a short cell gives up padding, so the logo never touches the figure
  const unit = l.kind === "ok" && l.unit ? (roomy ? l.unit : l.unit.split(" ")[0]) : l.kind === "long" ? (roomy ? l.unit : "days") : "";
  const last = h >= 140 && l.last && fits(l.last, w - pad * 2) ? l.last : "";
  return (
    <button type="button" aria-label={`${source.name}: ${l.says}`} onClick={onOpen} className={cn(CELL, TINT[l.kind], "size-full flex-col justify-between bg-background active:bg-card hover:bg-card")} style={{ padding: `${padY}px ${pad}px` }}>
      <span className="flex min-w-0 items-center gap-2">
        <Chip source={source} size={chip} />
        <span className={cn("min-w-0 flex-1 truncate leading-4 font-medium", roomy ? "text-sm" : w < 110 ? "text-xs" : "text-[13px]")}>{source.name}</span>
        {marked(l.kind) && <Mark kind={l.kind} />}
      </span>
      {last && <span className="truncate text-[13px] leading-5 text-muted-foreground">{last}</span>}
      {l.kind === "loading" ? (
        <Skeleton className="h-6 w-1/2" />
      ) : l.kind === "unread" ? (
        <span className="text-xs leading-4 text-muted-foreground">No feed</span>
      ) : l.n ? (
        <span className="flex min-w-0 items-baseline gap-1.5 leading-none">
          <span className={cn("shrink-0 font-medium tracking-tight whitespace-nowrap tabular-nums", tone(l.kind))} style={{ fontSize: l.kind === "maintenance" ? Math.round(fs * 0.7) : fs }}>
            {l.n}
          </span>
          {unit && <span className="truncate text-xs text-muted-foreground">{unit}</span>}
        </span>
      ) : (
        <span className="text-xs leading-4 text-muted-foreground">No incidents on record</span>
      )}
    </button>
  );
}

// B. An app icon: the logo on a chip, the name under it, tinted when the service is not fine.
function Icon({ source, l, w, h, onOpen }: CellProps) {
  const size = Math.round(Math.max(32, Math.min(52, w * 0.6, h - 36)));
  return (
    <button type="button" aria-label={`${source.name}: ${l.says}`} onClick={onOpen} className={cn(CELL, "size-full flex-col items-center justify-center gap-1.5 px-1 active:opacity-60")}>
      <span className="relative">
        <Chip source={source} size={size} dim={l.kind === "unread"} />
        <Badge kind={l.kind} />
      </span>
      <span className={cn("max-w-full truncate text-[11px] leading-4", tone(l.kind) || "text-foreground/80")}>{source.name}</span>
    </button>
  );
}

// B without names: the chip alone. Its name is in the hover card and the detail view.
function Bare({ source, l, w, h, onOpen }: CellProps) {
  const size = Math.round(Math.max(24, Math.min(36, Math.min(w, h) * 0.64)));
  return (
    <Hint
      render={
        <button type="button" aria-label={`${source.name}: ${l.says}`} onClick={onOpen} className={cn(CELL, "size-full items-center justify-center active:opacity-60")}>
          <span className="relative">
            <Chip source={source} size={size} dim={l.kind === "unread"} />
            <Badge kind={l.kind} />
          </span>
        </button>
      }
    >
      <p className="text-[13px] font-medium">{source.name}</p>
      <p className="text-secondary-foreground">{l.says}</p>
    </Hint>
  );
}

const FACE = { tile: Tile, icon: Icon, chip: Bare } satisfies Record<Level, (p: CellProps) => React.ReactNode>;

// ---------- open incidents: the only rich thing on the screen ----------

function IncidentRow({ source, result, tick, onOpen, named }: { source: Source; result?: Result; tick: number; onOpen: () => void; named?: Named }) {
  const past = result?.feed?.items.filter((i) => !i.upcoming) ?? [];
  const { fresh, long } = openIncidents(past, tick);
  const item = fresh[0] ?? long[0];
  if (!item) return null;
  const stage = Math.max(stageOf(item.phase), ...item.steps.map((s) => stageOf(s.phase)));
  // Feeds with a single time per incident know only the latest update, so their clock is a lower bound.
  const exact = item.steps.length > 0;
  const more = fresh.length + long.length - 1;
  return (
    <button type="button" onClick={onOpen} className={cn("relative flex w-full flex-col gap-2 bg-background px-4 pt-3.5 pb-3 text-left transition-colors duration-150 active:bg-card", HOT)}>
      <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />
      <span className="flex min-w-0 items-center gap-2">
        <Signal state="incident" live />
        <span className="truncate text-[15px] leading-5 font-medium tracking-tight">{source.name}</span>
        {more > 0 && <span className="shrink-0 text-xs text-muted-foreground">+{more} open</span>}
        <span className="ml-auto shrink-0 pl-2 font-mono text-[15px] leading-5 font-medium text-sig-down tabular-nums">
          {dur(tick - item.start.getTime())}
          {!exact && "+"}
        </span>
      </span>
      <span className="line-clamp-2 text-sm leading-5">{item.title}</span>
      {named && <NamedBy named={named} />}
      <span className="flex items-center gap-3">
        <span className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
          {STAGES.map((name, k) => (
            <span key={name} className={cn("h-1 rounded-full", k < stage ? "bg-sig-down/50" : k === stage ? "bg-sig-down" : "bg-tick")} />
          ))}
        </span>
        <span className="w-20 shrink-0 text-right text-xs leading-4">{STAGES[stage]}</span>
      </span>
    </button>
  );
}

// ---------- the phone wall ----------

// ponytail: the side panel (what is planned, since you last looked, recently resolved) and the all-services week lane
// are not on the phone screen; the detail view still has each service's history. Add a sheet for them if they are missed.
// ponytail: the quiet grid is ordered by name, not by the person's own arrangement, which is a desktop thing.
// `fit`: wall mode or an embed, where nothing may scroll, at any size the desktop layout does not fit (app/page.tsx).
// `lead`: a card shown above the incident rows (the shared card for services naming one provider), and the services
// it holds, which get no tile of their own. ponytail: hotRows does not count it, so in wall mode a tall one can push rows off. `named`: the
// provider's own row, with who names it.
export function PhoneWall({ sources, results, hot, tick, onOpen, fit, lead, named }: { sources: Source[]; results: Record<string, Result>; hot: Source[]; tick: number; onOpen: (s: Source) => void; fit?: boolean; lead?: { card: React.ReactNode; ids: Set<string> }; named?: Record<string, Named> }) {
  const [ref, area] = useSize();
  const [outer, page] = useSize();
  const [all, setAll] = useState(false);
  const hotIds = new Set([...hot.map((s) => s.id), ...(lead?.ids ?? [])]);
  const looks = new Map(sources.map((s) => [s.id, look(results[s.id], tick)]));
  const loud = (s: Source) => marked(looks.get(s.id)!.kind);
  const calm = quietOrder(sources.filter((s) => !hotIds.has(s.id)), loud);
  const g = phoneGrid(area.w, area.h, calm.length);
  const Face = FACE[g.level];
  const rest = calm.slice(g.shown);
  const rows = fit && page.h ? hotRows(page.h, page.w, calm.length, hot.length) : hot.length;

  return (
    // ponytail: the inset is 0 until the page opts in with viewport-fit=cover; without it the browser keeps the page clear of the notch and home bar itself.
    <div ref={outer} className="flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]">
      {(hot.length > 0 || lead) && (
        <div className="flex shrink-0 flex-col gap-px border-b bg-border">
          {lead?.card}
          {hot.slice(0, rows).map((s) => (
            <IncidentRow key={s.id} source={s} result={results[s.id]} tick={tick} onOpen={() => onOpen(s)} named={named?.[s.id]} />
          ))}
          {rows < hot.length && (
            <button type="button" onClick={() => setAll(true)} style={{ height: MORE_H - 1 }} className={cn("flex w-full shrink-0 items-center gap-2 bg-background px-4 text-left text-sm font-medium transition-colors duration-150 active:bg-card hover:bg-card", HOT)}>
              <Signal state="incident" live />
              {rows ? "+" : ""}
              {hot.length - rows} {hot.length - rows === 1 ? "incident" : "incidents"}
              <span className="ml-auto text-xs font-normal text-muted-foreground">Show all</span>
            </button>
          )}
        </div>
      )}
      {/* The grid is drawn inside a measured box and never sizes it, so it fills the screen exactly. With several
          incidents it keeps room for every service as bare chips, up to half a screen, and the page scrolls; in wall mode
          and embeds the cards that do not fit collapse into one row instead (hotRows). Tiles draw
          their own dividers, left and top, so a last row that is not full ends in plain background, not an empty box. */}
      <div ref={ref} className={cn("relative flex-1 basis-0", !calm.length && "hidden")} style={{ minHeight: `min(${chipHeight(area.w || 360, calm.length)}px, 50svh)` }}>
        {area.w > 0 && (
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${g.rows}, minmax(0, 1fr))` }}>
            {calm.slice(0, g.shown).map((s, i) => (
              <div key={s.id} className={cn("min-h-0 min-w-0", g.level === "tile" && [i % g.cols > 0 && "border-l", i >= g.cols && "border-t"])}>
                <Face source={s} l={looks.get(s.id)!} w={g.cellW} h={g.cellH} onOpen={() => onOpen(s)} />
              </div>
            ))}
            {g.more > 0 && (
              <button type="button" onClick={() => setAll(true)} className={cn(CELL, "flex-col items-center justify-center active:opacity-60")}>
                <span className="text-[13px] leading-4 font-medium tabular-nums">+{g.more}</span>
                <span className="text-[11px] leading-4 text-muted-foreground">{rest.some(loud) ? "more" : "quiet"}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <Sheet open={all} onOpenChange={setAll}>
        <SheetPopup side="bottom" className="max-h-[85dvh]">
          <SheetHeader>
            <SheetTitle className="text-base font-medium">All {sources.length} services</SheetTitle>
          </SheetHeader>
          <SheetPanel className="pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <ul className="-mx-2">
              {[...hot, ...calm].map((s) => {
                const l = hotIds.has(s.id) ? undefined : looks.get(s.id)!;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setAll(false);
                        onOpen(s);
                      }}
                      className="flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors duration-150 active:bg-foreground/[0.05] hover:bg-foreground/[0.04]"
                    >
                      <Chip source={s} size={20} />
                      <span className="truncate">{s.name}</span>
                      {l ? <Mark kind={l.kind} /> : <Signal state="incident" live />}
                      <span className={cn("ml-auto shrink-0 font-mono text-xs tabular-nums", !l ? "text-sig-down" : tone(l.kind) || "text-muted-foreground")}>{l ? l.note : "incident"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </SheetPanel>
        </SheetPopup>
      </Sheet>
    </div>
  );
}
