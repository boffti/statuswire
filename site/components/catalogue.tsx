"use client";

// Every service the feed reads: the state of all of them in one sentence, then each one as its own logo. Fine ones sit
// back in grey; one with an open incident or maintenance is in full colour with a ring. Clicking one puts it on the wall.
import { Hint, Logo, Signal } from "@/components/wall";
import type { Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import type { Now, Snapshot } from "~/lib/feed";

type Look = "ok" | "incident" | "maintenance" | "unread";
const WORD: Record<Look, string> = { ok: "No incidents", incident: "Incident open", maintenance: "Maintenance under way", unread: "Could not be read just now" };
const lookOf = (n?: Now): Look => (!n || n.unread ? "unread" : n.state);

export function Catalogue({ sources, now, onWall, onPick }: { sources: Source[]; now?: Snapshot; onWall: string[]; onPick: (s: Source) => void }) {
  const c: Record<Look, number> = { ok: 0, incident: 0, maintenance: 0, unread: 0 };
  for (const s of sources) c[lookOf(now?.vendors[s.id])]++;

  return (
    <>
      <h2 id="catalogue" className="max-w-[28ch] text-[clamp(30px,4vw,56px)] leading-[1.12] font-medium tracking-[-0.035em] text-balance">
        {now ? (
          <>
            Right now <span className="text-sig-ok">{c.ok}</span> services are fine, <span className="text-sig-down">{c.incident}</span> have an incident and{" "}
            <span className="text-sig-maint">{c.maintenance}</span> are in maintenance.
          </>
        ) : (
          "Reading every service"
        )}
      </h2>
      <div className="mt-14 grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-2">
        {sources.map((s) => {
          const v = now?.vendors[s.id];
          const look = lookOf(v);
          const o = v?.open?.[0] ?? v?.planned?.[0];
          const on = onWall.includes(s.id);
          return (
            <Hint
              key={s.id}
              className="w-72"
              render={
                <button
                  type="button"
                  aria-label={`${s.name}: ${WORD[look]}`}
                  onClick={() => onPick(s)}
                  className={cn(
                    "grid aspect-square place-items-center rounded-lg transition-[filter,opacity] duration-150 hover:opacity-100 hover:grayscale-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    look === "ok" || look === "unread" ? "opacity-35 grayscale" : "ring-2 ring-offset-2 ring-offset-background",
                    look === "incident" && "ring-sig-down",
                    look === "maintenance" && "ring-sig-maint",
                    on && "opacity-100 grayscale-0",
                  )}
                >
                  <Logo source={s} />
                </button>
              }
            >
              <p className="flex items-center gap-2 text-[13px] font-medium">
                {look !== "unread" && <Signal state={look} className="size-1.5" />}
                {s.name}
                <span className="ml-auto font-normal text-muted-foreground">{s.category}</span>
              </p>
              <p className="text-secondary-foreground">{WORD[look]}</p>
              {look !== "ok" && o && <p className="line-clamp-2 text-muted-foreground">{o.title}</p>}
              <p className="border-t pt-2 text-[11px] text-muted-foreground">{on ? "On the wall above" : "Click to put it on the wall above"}</p>
            </Hint>
          );
        })}
      </div>
    </>
  );
}
