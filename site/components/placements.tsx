/// <reference types="next/image-types/global" />
"use client";

// "Put it where your team already looks": a wall in each of the app's other ways of showing one, each with its own services (live.tsx SETS).
// Every one is the app's own code fed by the feed, not a picture: wall mode on a TV (WallWindow `tv`,
// scaled from 1280 by 720 as app/page.tsx does), the phone wall (components/phone-wall.tsx), live badges and an embed
// in a page, and a view link (lib/wall-link.ts) in a chat message with the link preview app/layout.tsx gives it.
// The page and chat around them are generic on purpose: no real product's look. Vendor text is rendered as text only.
import { useLayoutEffect, useState } from "react";
import { PhoneWall } from "@/components/phone-wall";
import { type Result, Signal } from "@/components/wall";
import type { Source } from "@/lib/feeds";
import { LIVE } from "@/lib/live";
import NUMBERS from "@/lib/numbers.json";
import { phoneSummary } from "@/lib/phone";
import { encodeWall } from "@/lib/wall-link";
import { currentState } from "@/lib/parse";
import og from "@/public/og.png";
import type { Sets } from "~/components/live";
import { WallWindow } from "~/components/wall-window";

const APP = "https://app.statuswire.foo";
const NUMBER = NUMBERS as Record<string, number>;
const visit = (s: Source) => window.open(s.page, "_blank", "noopener");

function useWidth() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, w] as const;
}

type Props = { sources: Source[]; results: Record<string, Result>; tick: number; checked: number; seconds?: boolean };

const hotOf = (sources: Source[], results: Record<string, Result>) => sources.filter((s) => results[s.id]?.feed && currentState(results[s.id].feed!) === "incident");

function Caption({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5 max-w-[52ch] text-[15px]">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-secondary-foreground">{children}</p>
    </div>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-card px-1.5 py-0.5 font-mono text-[13px] [overflow-wrap:anywhere] text-foreground">{children}</code>;

// Wall mode on a TV: laid out at 1280 by 720 and scaled to the screen, as app/page.tsx does with WALL_BASE.
// The hero draws it too, when W puts its wall in wall mode.
export function Tv(p: Props) {
  const [ref, w] = useWidth();
  return (
    <div>
      <div className="rounded-[14px] border bg-neutral-950 p-[clamp(6px,1vw,12px)]">
        <div ref={ref} className="relative aspect-video overflow-hidden rounded-[4px]">
          {w > 0 && (
            <div className="absolute top-0 left-0 h-[720px] w-[1280px] origin-top-left" style={{ transform: `scale(${w / 1280})` }}>
              <WallWindow {...p} tv />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// The phone wall, with the one line the app's header says on a phone.
function Phone({ sources, results, tick }: Props) {
  const hot = hotOf(sources, results);
  const ready = tick > 0 && sources.some((s) => results[s.id]);
  const maint = sources.filter((s) => results[s.id]?.feed && currentState(results[s.id].feed!) === "maintenance").length;
  const unread = sources.filter((s) => results[s.id]?.error).length;
  return (
    <div className="mx-auto w-full max-w-[300px] rounded-[36px] border bg-neutral-950 p-2.5">
      <div className="flex h-[580px] flex-col overflow-hidden rounded-[28px] bg-background">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          {ready && <Signal state={hot.length ? "incident" : maint ? "maintenance" : "ok"} live={!!hot.length} />}
          <span className="truncate text-[15px] font-medium">{ready ? phoneSummary({ total: sources.length, down: hot.length, maint, unread }) : "Checking your services"}</span>
        </div>
        {ready && <PhoneWall sources={sources} results={results} hot={hot} tick={tick} onOpen={visit} fit />}
      </div>
    </div>
  );
}

// A plain page with live badges (the feed service's /v1/badge/<id>.svg, as Copy badge gives them) and the embed, which
// in a frame this narrow draws the phone layout, as /embed does under 1024 pixels.
function Doc({ sources, results, tick }: Props) {
  const hot = hotOf(sources, results);
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-background">
      <div className="flex h-9 items-center gap-2 border-b bg-card px-4 text-xs text-muted-foreground">
        <span className="truncate">Payments / Runbooks / Checkout vendors</span>
      </div>
      <div className="p-[clamp(16px,3vw,28px)]">
        <p className="text-xl font-medium tracking-[-0.015em]">Checkout vendors</p>
        <p className="mt-1.5 text-sm text-secondary-foreground">Check these before you open an incident of our own.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {LIVE &&
            sources.map((s) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={s.id} src={`${LIVE}/v1/badge/${encodeURIComponent(s.id)}.svg`} alt={`${s.name} status`} height={24} className="h-6 w-auto" />
            ))}
        </div>
        <div className="mt-5 flex aspect-video flex-col overflow-hidden rounded-lg border">
          {tick > 0 && <PhoneWall sources={sources} results={results} hot={hot} tick={tick} onOpen={visit} fit />}
        </div>
      </div>
    </div>
  );
}

// A view link pasted in a chat, with the preview a chat app draws from the wall's Open Graph tags (app/layout.tsx).
// ponytail: the preview's words are copied from app/layout.tsx; importing it would bring the app's styles with it.
function Chat({ sources }: Props) {
  const code = encodeWall(sources.flatMap((s) => (s.id in NUMBER ? [NUMBER[s.id]] : [])));
  const link = `${APP}/#w=${code}`;
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-background">
      <div className="flex h-9 items-center border-b bg-card px-4 text-xs text-muted-foreground">#incidents</div>
      <div className="flex gap-3 p-[clamp(16px,3vw,24px)]">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-xs font-medium text-secondary-foreground">You</span>
        <div className="min-w-0 flex-1 text-sm">
          <p>
            <span className="font-medium">You</span> <span className="text-xs text-muted-foreground">now</span>
          </p>
          <p className="mt-1">Is it us or them? This is every vendor the build depends on:</p>
          <a href={link} target="_blank" rel="noopener" className="mt-1 block font-mono text-[13px] [overflow-wrap:anywhere] text-secondary-foreground underline decoration-border underline-offset-4 hover:text-foreground">
            {link}
          </a>
          <a href={link} target="_blank" rel="noopener" className="mt-3 block max-w-[420px] border-l-2 pl-3 transition-colors duration-150 hover:border-foreground/40">
            <span className="block text-xs text-muted-foreground">statuswire</span>
            <span className="mt-0.5 block font-medium">statuswire</span>
            <span className="mt-0.5 block text-secondary-foreground">Every status page you depend on, in one place. Free, open source, no account.</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={og.src} width={og.width} height={og.height} alt="" className="mt-2 h-auto w-full rounded-md border" />
          </a>
        </div>
      </div>
    </div>
  );
}

// Each place draws its own set of services (site/components/live.tsx SETS), so no two show the same wall.
export function Placements({ sets, ...rest }: Omit<Props, "sources"> & { sets: Sets }) {
  const p = (k: keyof Sets): Props => ({ ...rest, sources: sets[k] });
  return (
    <div className="grid gap-x-12 gap-y-16">
      <div className="grid items-start gap-x-12 gap-y-16 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <Tv {...p("tv")} />
          <Caption title="A TV in wall mode">
            Turn on Wall mode in the menu, or add <Code>?wall</Code> to a view link: <Code>app.statuswire.foo/?wall#w=…</Code>. Only the tiles, scaled up with the
            screen, which it asks to keep awake.
          </Caption>
        </div>
        <div className="min-w-0">
          <Phone {...p("phone")} />
          <Caption title="Your phone">Under 640 pixels wide the wall fits one screen: open incidents on top, the rest as tiles, icons or chips, as room allows.</Caption>
        </div>
      </div>
      <div className="grid items-start gap-x-12 gap-y-16 lg:grid-cols-2">
        <div className="min-w-0">
          <Doc {...p("doc")} />
          <Caption title="A README, wiki or dashboard">
            Copy badge on a service gives a live badge. Copy embed code in the menu gives the whole wall, at <Code>/embed#w=…</Code>
          </Caption>
        </div>
        <div className="min-w-0">
          <Chat {...p("chat")} />
          <Caption title="A chat message">Get view link in the menu puts the wall in the link itself. Whoever opens it sees it read-only, and their own wall is unchanged.</Caption>
        </div>
      </div>
    </div>
  );
}
