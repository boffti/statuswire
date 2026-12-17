"use client";

// "Open right now": the newest incidents across every service, each with how far along it is (the wall's own stage
// tracker) and how long it has run against how long this vendor usually takes, worked out as the wall does it.
// Vendor text is rendered as text only.
import { useEffect, useState } from "react";
import { dur, Hint, type Result, Signal, Stages, typical } from "@/components/wall";

export type Open = { id: string; name: string; title: string; link: string; phase: string; at: string };

const safe = (u?: string) => (u && /^https:\/\//.test(u) ? u : undefined);

export function OpenNow({ rows, tick, load }: { rows: Open[]; tick: number; load: (id: string) => Promise<Result> }) {
  const [hist, setHist] = useState<Record<string, Result>>({});
  const ids = rows.map((r) => r.id).join();

  useEffect(() => {
    for (const id of new Set(ids.split(",").filter(Boolean)))
      load(id).then((r) => setHist((h) => ({ ...h, [id]: r })));
  }, [ids, load]);

  return (
    <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {rows.map((o) => {
        const items = hist[o.id]?.feed?.items;
        const item = items?.find((i) => i.link === o.link) ?? items?.find((i) => i.state === "incident");
        const usual = hist[o.id]?.health?.resolve?.usual ?? (items && typical(items));
        const since = item ? item.start.getTime() : Date.parse(o.at);
        return (
          <li key={o.id + o.link} className="grid min-w-0">
            <Hint
              className="w-80"
              render={
                <a
                  href={safe(o.link) ?? "#"}
                  target="_blank"
                  rel="noopener"
                  className="group flex min-w-0 flex-col gap-5 rounded-xl border bg-card p-5 transition-colors duration-150 hover:border-foreground/20"
                >
                  <div className="flex items-start gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2.5 text-[15px]">
                        <Signal state="incident" />
                        {o.name}
                      </p>
                      <p className="mt-1.5 line-clamp-2 text-[15px] text-secondary-foreground transition-colors duration-150 group-hover:text-foreground">{o.title}</p>
                    </div>
                    <span className="shrink-0 text-right">
                    <span className="block font-mono text-lg leading-none text-sig-down tabular-nums">{tick ? dur(tick - since) : ""}</span>
                    <span className="mt-1.5 block text-xs text-muted-foreground">{usual ? `usually ${dur(usual)}` : "and counting"}</span>
                    </span>
                  </div>
                  <div className="mt-auto min-h-[38px]">{item && <Stages item={item} />}</div>
                </a>
              }
            >
              <p className="flex items-center gap-2 text-[13px] font-medium">
                <Signal state="incident" className="size-1.5" />
                {o.name}
                <span className="ml-auto font-normal text-muted-foreground">{item?.phase || o.phase}</span>
              </p>
              {item?.update ? <p className="line-clamp-5 text-secondary-foreground">{item.update}</p> : <p className="text-muted-foreground">No update text in this feed</p>}
              <p className="border-t pt-2 text-[11px] text-muted-foreground">Opens {o.name}&rsquo;s own page for this incident</p>
            </Hint>
          </li>
        );
      })}
    </ul>
  );
}
