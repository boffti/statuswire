"use client";

// "Run your own": the commands type themselves once the section is in view, then the wall they start opens beside
// them, showing the dashboard's default services as the feed has them now. No made-up command output.
// With reduced motion everything is shown at once.
import { useEffect, useRef, useState } from "react";
import { dur, Signal } from "@/components/wall";
import { DEFAULT_IDS } from "@/lib/feeds";
import type { State } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { snapshot } from "~/lib/feed";

const SCRIPT: { text: string; cmd?: boolean }[] = [
  { text: "# get the code" },
  { text: "git clone https://github.com/boffti/statuswire && cd statuswire", cmd: true },
  { text: "" },
  { text: "# build the wall" },
  { text: "docker build -t statuswire .", cmd: true },
  { text: "" },
  { text: "# run it" },
  { text: "docker run -d --name statuswire -p 3000:3000 statuswire", cmd: true },
  { text: "" },
  { text: "# then open http://localhost:3000" },
];
const PAUSE = 14; // ticks of stillness after each command, as if it ran
const cost = (l: (typeof SCRIPT)[number]) => (l.cmd ? l.text.length + PAUSE : 0);
const AT = SCRIPT.map((_, i) => SCRIPT.slice(0, i).reduce((n, l) => n + cost(l), 0)); // ticks before each line starts
const TOTAL = AT[AT.length - 1] + cost(SCRIPT[SCRIPT.length - 1]);

export function Terminal() {
  const ref = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(0);
  const [wall, setWall] = useState<{ id: string; name: string; state: State | "unread"; since?: number }[]>([]);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || timer) return;
        io.disconnect();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setTyped(TOTAL);
        timer = setInterval(() => setTyped((t) => (t >= TOTAL ? (clearInterval(timer), t) : t + 1)), 32);
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    snapshot().then(
      ({ sources, now }) => {
        setNow(Date.now());
        setWall(
          DEFAULT_IDS.map((id) => {
            const v = now.vendors[id];
            const at = v?.state === "ok" ? v.last?.at : undefined; // for an open event the feed's time is its latest update, not its start
            return { id, name: sources.find((s) => s.id === id)?.name ?? id, state: !v || v.unread ? "unread" : v.state, since: at ? Date.parse(at) : undefined };
          }),
        );
      },
      () => {},
    );
    return () => {
      io.disconnect();
      clearInterval(timer);
    };
  }, []);

  const done = typed >= TOTAL;
  // How much of each command is typed so far, and where the caret sits: on the command being typed or just run.
  const shown = SCRIPT.map((l, i) => (l.cmd ? Math.max(0, Math.min(l.text.length, typed - AT[i])) : 0));
  const caretAt = done ? -1 : SCRIPT.findIndex((l, i) => l.cmd && typed < AT[i] + cost(l));

  return (
    <div ref={ref} className="grid gap-4">
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex h-9 items-center gap-1.5 border-b px-4">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-2.5 rounded-full bg-tick" />
          ))}
          <span className="ml-3 font-mono text-xs text-muted-foreground">~</span>
        </div>
        <pre className="min-h-[340px] px-5 py-4 font-mono text-[13px] leading-[1.75] break-all whitespace-pre-wrap text-secondary-foreground">
          {SCRIPT.map((l, i) => {
            if (!l.cmd) {
              // A comment shows once everything above it has been typed.
              return (
                <span key={i} className={cn("block min-h-[1.75em] text-muted-foreground", typed < AT[i] && "invisible")}>
                  {l.text}
                </span>
              );
            }
            return (
              <span key={i} className="block">
                <span className="text-muted-foreground select-none">$ </span>
                <span className="text-foreground">{l.text.slice(0, shown[i])}</span>
                {i === caretAt && <span className="ml-px inline-block h-[1.1em] w-[0.55em] translate-y-[0.2em] bg-foreground/70" />}
              </span>
            );
          })}
        </pre>
      </div>

      <div
        aria-hidden={!done}
        className={cn("overflow-hidden rounded-xl border bg-background transition-[opacity,transform] duration-500 ease-(--ease-out-soft)", done ? "opacity-100" : "translate-y-2 opacity-0")}
      >
        <div className="flex h-9 items-center gap-3 border-b px-4">
          <span className="rounded-md bg-card px-2.5 py-0.5 font-mono text-xs text-muted-foreground">localhost:3000</span>
        </div>
        <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
          {wall.map((t) => (
            <div key={t.id} className="flex min-h-[104px] flex-col justify-between gap-4 bg-background p-3.5">
              <span className="flex items-center gap-2 text-sm">
                {t.state === "unread" ? <span className="size-2 rounded-full ring-1 ring-muted-foreground ring-inset" /> : <Signal state={t.state} />}
                {t.name}
              </span>
              <span className="flex items-baseline gap-1.5">
                {t.since && now > 0 && t.state !== "unread" && (
                  <span className={cn("font-mono text-xl leading-none tabular-nums", t.state === "incident" ? "text-sig-down" : t.state === "maintenance" ? "text-sig-maint" : "text-foreground")}>
                    {dur(now - t.since).split(" ")[0]}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {t.state === "unread" ? "could not be read" : t.state === "ok" ? (t.since ? "quiet" : "no incidents") : t.state === "incident" ? "incident open" : "maintenance under way"}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
