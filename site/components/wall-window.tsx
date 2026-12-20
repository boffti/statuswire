"use client";

// The wall as the dashboard draws it, in a window: the same header line, incident cards, tiles and shared timeline,
// from components/wall.tsx. Read-only: a click opens the vendor's own status page instead of the detail view.
// `address` puts it in a quiet browser frame. `tv` draws it as wall mode does on a TV: no header and no timeline, laid out
// at 1280 by 720 with the desktop sizes at any page width, for the caller to scale (app/page.tsx, WALL_BASE).
// `seconds`: the caller ticks every second, so clocks show seconds. When a re-read changes a service's state or brings a
// new open event, its tile or card fades the change in once.
import { DragDropProvider } from "@dnd-kit/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AllLane, dur, IncidentCard, type Result, Seconds, Signal, Tile } from "@/components/wall";
import { Skeleton } from "@/components/ui/skeleton";
import type { Source } from "@/lib/feeds";
import { currentState } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { verdict } from "@/lib/wall";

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

const visit = (s: Source) => window.open(s.page, "_blank", "noopener");

// The desktop sizes of a tile (components/wall.tsx IN_GRID) without the `lg:` that ties them to the page's width.
const TV_TILES =
  "flex h-full flex-wrap *:min-h-0! *:shrink-0! *:h-[calc((100%-(var(--rows)-1)*1px)/var(--rows))]! *:basis-[calc((100%-(var(--cols)-1)*1px)/var(--cols)-1px)]!";

type Props = { sources: Source[]; results: Record<string, Result>; tick: number; checked: number; address?: string; tv?: boolean; seconds?: boolean };

// What counts as a change worth showing: the state, and which events are open.
const sig = (r?: Result) => (r?.feed ? `${currentState(r.feed)} ${r.feed.items.filter((i) => !i.upcoming && i.state !== "ok").map((i) => i.link).join(" ")}` : undefined);

// Fades in a tile or card whose service changed since the last read. Not on first paint, and not with reduced motion.
function useChanged(sources: Source[], results: Record<string, Result>, hotRef: React.RefObject<HTMLDivElement | null>, calmRef: React.RefObject<HTMLDivElement | null>) {
  const seen = useRef(new Map<string, string>());
  useEffect(() => {
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hot = sources.filter((s) => results[s.id]?.feed && currentState(results[s.id].feed!) === "incident");
    const calm = sources.filter((s) => !hot.includes(s));
    for (const s of sources) {
      const now = sig(results[s.id]);
      if (now === undefined) continue;
      const was = seen.current.get(s.id);
      seen.current.set(s.id, now);
      if (was === undefined || was === now || quiet) continue;
      const el = hot.includes(s) ? hotRef.current?.children[hot.indexOf(s)] : calmRef.current?.children[calm.indexOf(s)];
      el?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    }
  }, [sources, results, hotRef, calmRef]);
}

export function WallWindow({ sources, results, tick, checked, address, tv, seconds }: Props) {
  const state = (s: Source) => (results[s.id]?.feed ? currentState(results[s.id].feed!) : undefined);
  const hot = sources.filter((s) => state(s) === "incident");
  const calm = sources.filter((s) => state(s) !== "incident");
  const [gridRef, size] = useSize();
  const wide = size.w >= 640;
  // On a TV, the column count wall mode picks (app/page.tsx useFitGrid): tiles closest to 16:10 and as large as possible.
  const fit = (c: number) => Math.min(size.w / c / 1.6, size.h / Math.ceil(calm.length / c));
  const cols = tv ? Array.from({ length: Math.max(1, calm.length) }, (_, i) => i + 1).reduce((a, c) => (fit(c) > fit(a) ? c : a), 1) : size.w >= 900 ? 3 : wide ? 2 : 1;
  const rows = Math.max(1, Math.ceil(calm.length / cols));
  const desk = tv || (typeof window !== "undefined" && window.innerWidth >= 1024);
  const box = desk ? { w: size.w / cols, h: size.h / rows } : { w: wide ? size.w / 2 : size.w, h: 250 };
  const ready = tick > 0 && sources.some((s) => results[s.id]);

  const down = hot.map((s) => {
    const open = results[s.id]?.feed?.items.find((i) => i.state === "incident");
    return { name: s.name, for: open ? dur(tick - open.start.getTime()) : undefined };
  });
  const maint = calm.filter((s) => state(s) === "maintenance").map((s) => s.name);
  const unread = sources.filter((s) => results[s.id]?.error).length;
  const hotRef = useRef<HTMLDivElement>(null);
  const calmRef = useRef<HTMLDivElement>(null);
  useChanged(sources, results, hotRef, calmRef);
  const age = Math.max(0, Math.round((tick - checked) / 1000));

  return (
    <Seconds.Provider value={!!seconds}>
    <div className={cn("overflow-hidden bg-background", tv ? "size-full" : "rounded-2xl border shadow-[0_24px_64px_-24px_rgb(0_0_0/0.35)]")}>
      {address && (
        <div className="flex h-9 items-center border-b bg-card px-4">
          <span className="mx-auto truncate rounded-md bg-background px-3 py-0.5 font-mono text-xs text-muted-foreground">{address}</span>
        </div>
      )}
      {!tv && (
      <header className="flex h-12 items-center gap-4 border-b px-5 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <Signal state="ok" />
          statuswire
        </span>
        <span className="h-4 w-px bg-border max-sm:hidden" />
        <span className="flex min-w-0 items-center gap-2 max-sm:hidden">
          {ready && <Signal state={down.length ? "incident" : maint.length ? "maintenance" : "ok"} live={!!down.length} />}
          <span className="truncate">{ready ? verdict({ total: sources.length, down, maint, unread }) : "Reading the feed"}</span>
        </span>
        <span className="ml-auto shrink-0 font-mono text-[13px] text-muted-foreground tabular-nums">
          {ready && `${new Date(tick).toISOString().slice(11, seconds ? 19 : 16)} UTC`}
          {ready && checked > 0 && <span className="ml-4 max-md:hidden">checked {seconds && age < 90 ? `${age}s` : `${Math.round(age / 60)}m`} ago</span>}
        </span>
      </header>
      )}

      <div className={cn("flex flex-col", tv ? "h-full" : "lg:h-[min(640px,72vh)]")}>
        {hot.length > 0 && (
          <div ref={hotRef} className={cn("flex min-h-0 gap-px border-b bg-border", tv ? "flex-[42_1_0%] *:min-h-0! *:flex-1!" : "max-lg:flex-col lg:flex-[50_1_0%]")}>
            {hot.map((s) => (
              <IncidentCard key={s.id} source={s} result={results[s.id]} tick={tick} onOpen={() => visit(s)} />
            ))}
          </div>
        )}
        <div ref={gridRef} className={cn("min-h-0", tv ? (hot.length ? "flex-[58_1_0%]" : "flex-1") : hot.length ? "lg:flex-[50_1_0%]" : "lg:flex-1")}>
          {ready ? (
            <DragDropProvider>
              <div ref={calmRef} className={cn("gap-px bg-border", tv ? TV_TILES : "max-lg:grid sm:max-lg:grid-cols-2 lg:flex lg:h-full lg:flex-wrap")} style={{ "--cols": cols, "--rows": rows } as React.CSSProperties}>
                {calm.map((s, i) => (
                  <Tile key={s.id} source={s} result={results[s.id]} tick={tick} box={box} index={i} movable={false} onOpen={() => visit(s)} />
                ))}
              </div>
            </DragDropProvider>
          ) : (
            <div className="grid h-full min-h-80 grid-cols-1 gap-px bg-border sm:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex flex-col justify-between gap-6 bg-background p-6">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-10 w-1/2" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {ready && !tv && (
        <section className="border-t lg:h-[84px] max-sm:hidden">
          <AllLane sources={sources} results={results} now={tick} onOpen={visit} />
        </section>
      )}
    </div>
    </Seconds.Provider>
  );
}
