"use client";

// The wall as the dashboard draws it, in a window: the same header line, incident cards, tiles and shared timeline,
// from components/wall.tsx. Read-only: a click opens the vendor's own status page instead of the detail view.
import { DragDropProvider } from "@dnd-kit/react";
import { useLayoutEffect, useState } from "react";
import { AllLane, dur, IncidentCard, type Result, Signal, Tile, utcTime } from "@/components/wall";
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

export function WallWindow({ sources, results, tick, checked }: { sources: Source[]; results: Record<string, Result>; tick: number; checked: number }) {
  const state = (s: Source) => (results[s.id]?.feed ? currentState(results[s.id].feed!) : undefined);
  const hot = sources.filter((s) => state(s) === "incident");
  const calm = sources.filter((s) => state(s) !== "incident");
  const [gridRef, size] = useSize();
  const wide = size.w >= 640;
  const cols = size.w >= 900 ? 3 : wide ? 2 : 1;
  const rows = Math.max(1, Math.ceil(calm.length / cols));
  const desk = typeof window !== "undefined" && window.innerWidth >= 1024;
  const box = desk ? { w: size.w / cols, h: size.h / rows } : { w: wide ? size.w / 2 : size.w, h: 250 };
  const ready = tick > 0 && sources.some((s) => results[s.id]);

  const down = hot.map((s) => {
    const open = results[s.id]?.feed?.items.find((i) => i.state === "incident");
    return { name: s.name, for: open ? dur(tick - open.start.getTime()) : undefined };
  });
  const maint = calm.filter((s) => state(s) === "maintenance").map((s) => s.name);
  const unread = sources.filter((s) => results[s.id]?.error).length;

  return (
    <div className="overflow-hidden rounded-2xl border bg-background shadow-[0_24px_64px_-24px_rgb(0_0_0/0.35)]">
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
          {ready && `${utcTime(new Date(tick))}`}
          {ready && checked > 0 && <span className="ml-4 max-md:hidden">checked {Math.max(0, Math.round((tick - checked) / 60_000))}m ago</span>}
        </span>
      </header>

      <div className="flex flex-col lg:h-[min(640px,72vh)]">
        {hot.length > 0 && (
          <div className="flex min-h-0 gap-px border-b bg-border max-lg:flex-col lg:flex-[42_1_0%]">
            {hot.map((s) => (
              <IncidentCard key={s.id} source={s} result={results[s.id]} tick={tick} onOpen={() => visit(s)} />
            ))}
          </div>
        )}
        <div ref={gridRef} className={cn("min-h-0", hot.length ? "lg:flex-[58_1_0%]" : "lg:flex-1")}>
          {ready ? (
            <DragDropProvider>
              <div className="gap-px bg-border max-lg:grid sm:max-lg:grid-cols-2 lg:flex lg:h-full lg:flex-wrap" style={{ "--cols": cols, "--rows": rows } as React.CSSProperties}>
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

      {ready && (
        <section className="border-t lg:h-[84px] max-sm:hidden">
          <AllLane sources={sources} results={results} now={tick} onOpen={visit} />
        </section>
      )}
    </div>
  );
}
