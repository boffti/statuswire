"use client";

// Every service the feed reads: the state of all of them in one sentence, then each one as its own logo. Fine ones sit
// back in grey; one with an open incident or maintenance is in full colour with a ring. Clicking one puts it on the wall.
// The logos run past in rows as wide as the screen, each the other way from the one above. Everything stops while the
// pointer or the keyboard is on them, or for good with the button. With reduced motion set nothing moves, and each row
// scrolls by hand.
import { PauseIcon, PlayIcon } from "lucide-react";
import { memo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Hint, Logo, Signal } from "@/components/wall";
import type { Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import type { Now, Snapshot } from "~/lib/feed";

type Look = "ok" | "incident" | "maintenance" | "unread";
const WORD: Record<Look, string> = { ok: "No incidents", incident: "Incident open", maintenance: "Maintenance under way", unread: "Could not be read just now" };
const lookOf = (n?: Now): Look => (!n || n.unread ? "unread" : n.state);

type Props = { sources: Source[]; now?: Snapshot; onWall: string[]; onPick: (s: Source) => void };

const ROWS = 10;
const PITCH = 4.25; // rem: a logo (size-14) and the space after it (mr-3)
const REPEAT = 60; // how many logos follow a row's last one again, so the loop has no gap: enough for a 4,000-pixel screen

export function Catalogue(props: Props) {
  const { sources, now } = props;
  const [paused, setPaused] = useState(false);
  const c: Record<Look, number> = { ok: 0, incident: 0, maintenance: 0, unread: 0 };
  for (const s of sources) c[lookOf(now?.vendors[s.id])]++;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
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
        <Button variant="outline" className="motion-reduce:hidden" onClick={() => setPaused(!paused)}>
          {paused ? <PlayIcon /> : <PauseIcon />}
          {paused ? "Play" : "Pause"}
        </Button>
      </div>
      <Rows {...props} paused={paused} />
    </>
  );
}

// `memo`: the page around it renders every second for its clock, and there are about 1,500 logos here. `onPick` is a
// new function each time, but one with the same effect while the snapshot and the wall are the same.
const same = (a: Props & { paused: boolean }, b: Props & { paused: boolean }) =>
  a.now === b.now && a.paused === b.paused && a.sources.length === b.sources.length && a.onWall.join() === b.onWall.join();
const Rows = memo(function Rows({ sources, now, onWall, onPick, paused }: Props & { paused: boolean }) {
  const rows = Array.from({ length: ROWS }, (_, r) => sources.filter((_, i) => i % ROWS === r));
  return (
    <div className="group mt-14 ml-[calc(50%-50vw)] w-screen" data-paused={paused || undefined}>
      {rows.map((row, r) => (
        <div
          key={r}
          // A logo reached with the keyboard is brought into view: its row goes back to its start and scrolls to it.
          className="overflow-x-hidden py-1.5 motion-reduce:overflow-x-auto"
          onFocus={(e) => e.target.matches(":focus-visible") && e.target.scrollIntoView({ block: "nearest", inline: "center" })}
          onBlur={(e) => { e.currentTarget.scrollLeft = 0; }}
        >
          <div
            className="flex w-max animate-[marquee_linear_infinite] group-hover:[animation-play-state:paused] group-has-[[data-popup-open]]:[animation-play-state:paused] group-data-paused:[animation-play-state:paused] has-[:focus-visible]:animate-none motion-reduce:animate-none"
            style={{ "--w": `${-row.length * PITCH}rem`, animationDuration: `${row.length * 2.5}s`, animationDirection: r % 2 ? "reverse" : undefined } as React.CSSProperties}
          >
            {row.concat(row.slice(0, REPEAT)).map((s, i) => (
              <Mark key={i} s={s} now={now} on={onWall.includes(s.id)} onPick={onPick} again={i >= row.length} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}, same);

// `again`: one of the repeats at a row's end. It works with the pointer, and the keyboard and assistive tech skip it.
function Mark({ s, now, on, onPick, again }: { s: Source; now?: Snapshot; on: boolean; onPick: (s: Source) => void; again: boolean }) {
  const v = now?.vendors[s.id];
  const look = lookOf(v);
  const o = v?.open?.[0] ?? v?.planned?.[0];
  return (
    <Hint
      className="w-72"
      render={
        <button
          type="button"
          tabIndex={again ? -1 : undefined}
          aria-hidden={again || undefined}
          aria-label={`${s.name}: ${WORD[look]}`}
          onClick={() => onPick(s)}
          className={cn(
            "mr-3 grid size-14 shrink-0 place-items-center rounded-xl transition-[filter,opacity] duration-150 hover:opacity-100 hover:grayscale-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            look === "ok" || look === "unread" ? "opacity-35 grayscale" : "ring-2 ring-offset-2 ring-offset-background",
            look === "incident" && "ring-sig-down",
            look === "maintenance" && "ring-sig-maint",
            on && "opacity-100 grayscale-0",
          )}
        >
          <Logo source={s} large sheet />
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
}
