/// <reference types="next/image-types/global" />
"use client";

// The drawings for "Put it where your team already looks" (where.tsx): a wall in each of the app's other ways of showing one,
// each with its own services (live.tsx SETS), at full size and small enough for a tile.
// Every one is the app's own code fed by the feed, not a picture: wall mode on a TV (WallWindow `tv`,
// scaled from 1280 by 720 as app/page.tsx does), the phone wall (components/phone-wall.tsx), and three things
// you paste, each with what it turns into: badges in a README, the embed in a wiki page, and a view link
// (lib/wall-link.ts) in a chat with the preview app/layout.tsx gives it. Those three are drawings of the kind of app each
// goes in, with their colours kept inside them. Their buttons and sidebars are only scenery, hidden from assistive tech.
// Vendor text is rendered as text only.
import { BookMarkedIcon, BookOpenIcon, CircleDotIcon, CodeIcon, EllipsisIcon, FileTextIcon, GitPullRequestIcon, GlobeIcon, GripVerticalIcon, PencilIcon, PlusIcon, StarIcon, UsersIcon } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { PhoneWall } from "@/components/phone-wall";
import { type Result, Signal } from "@/components/wall";
import type { Source } from "@/lib/feeds";
import { LIVE } from "@/lib/live";
import NUMBERS from "@/lib/numbers.json";
import { phoneGrid, phoneSummary } from "@/lib/phone";
import { encodeWall, shareLinks } from "@/lib/wall-link";
import { currentState } from "@/lib/parse";
import { cn } from "@/lib/utils";
import og from "@/public/og.png";
import { shown, useClip } from "~/components/clip";
import { WallWindow } from "~/components/wall-window";

const APP = "https://app.statuswire.foo";
const FEED = "https://feeds.statuswire.foo"; // the address in a copied badge; this page may itself read a local feed
export const SYSTEM = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif';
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

export type Props = { sources: Source[]; results: Record<string, Result>; tick: number; checked: number; seconds?: boolean };

const hotOf = (sources: Source[], results: Record<string, Result>) => sources.filter((s) => results[s.id]?.feed && currentState(results[s.id].feed!) === "incident");

export const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-card px-1.5 py-0.5 font-mono text-[13px] [overflow-wrap:anywhere] text-foreground">{children}</code>;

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
// `small`: the top of the phone, as tall as its box, running off the bottom edge. The wall inside still fits what shows.
export function Phone({ sources, results, tick, small }: Props & { small?: boolean }) {
  const hot = hotOf(sources, results);
  const ready = tick > 0 && sources.some((s) => results[s.id]);
  const maint = sources.filter((s) => results[s.id]?.feed && currentState(results[s.id].feed!) === "maintenance").length;
  const unread = sources.filter((s) => results[s.id]?.error).length;
  return (
    <div className={cn("mx-auto flex w-full max-w-[300px] flex-col border bg-neutral-950 p-2.5", small ? "h-full rounded-t-[36px] border-b-0 pb-0" : "rounded-[36px]")}>
      <div className={cn("flex flex-col overflow-hidden bg-background", small ? "min-h-0 flex-1 rounded-t-[28px]" : "h-[580px] rounded-[28px]")}>
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          {ready && <Signal state={hot.length ? "incident" : maint ? "maintenance" : "ok"} live={!!hot.length} />}
          <span className="truncate text-[15px] font-medium">{ready ? phoneSummary({ total: sources.length, down: hot.length, maint, unread }) : "Checking your services"}</span>
        </div>
        {ready && <PhoneWall sources={sources} results={results} hot={hot} tick={tick} onOpen={visit} fit />}
      </div>
    </div>
  );
}

// ---------- pasted into other tools: what you paste, and what it turns into ----------

export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-current";
const codeOf = (list: Source[]) => encodeWall(list.flatMap((s) => (s.id in NUMBER ? [NUMBER[s.id]] : [])));

// Code with the parts that `mark` captures in the string colour of json.tsx.
export const Marked = ({ code, mark }: { code: string; mark: RegExp }) =>
  code.split(mark).map((t, k) =>
    k % 2 ? (
      <span key={k} className="text-[#8a5300] dark:text-[#e3b778]">
        {t}
      </span>
    ) : (
      t
    ),
  );

// A project's README.md in an editor, and the repository page it makes. The badge lines are what Copy badge gives
// (components/walls.tsx copyBadge), the first one picked out. The badges are the feed's own, in the page's theme.
export const HUB = "[--line:#d1d9e0] [--quiet:#59636e] bg-white text-[#1f2328] dark:[--line:#3d444d] dark:[--quiet:#9198a1] dark:bg-[#0d1117] dark:text-[#f0f6fc]";
const ABOUT = "The web shop: catalogue, cart and checkout.";
const INSTALL = ["pnpm install", "pnpm dev"];
const badgeOf = (s: Source) => `[![${s.name} status](${FEED}/v1/badge/${s.id}.svg)](${s.page || s.url})`;

// The feed's own badges, in the page's theme.
// `small`: two of them in the bento's small card, all of them on a phone.
const Badges = ({ sources, small }: { sources: Source[]; small?: boolean }) => (
  <p className="flex flex-wrap gap-x-1.5 gap-y-2">
    {LIVE &&
      sources.map((s, k) => {
        const hide = small && k > 1 && "lg:hidden";
        const src = `${LIVE}/v1/badge/${encodeURIComponent(s.id)}.svg?theme=`;
        const badge = (
          <picture>
            <source srcSet={`${src}dark`} media="(prefers-color-scheme: dark)" />
            <img src={`${src}light`} alt={`${s.name} status`} height={24} className="h-6 w-auto" />
          </picture>
        );
        return /^https:/.test(s.page) ? (
          <a key={s.id} href={s.page} target="_blank" rel="noopener" className={cn("rounded-full", FOCUS, hide)}>
            {badge}
          </a>
        ) : (
          <span key={s.id} className={cn(hide)}>{badge}</span>
        );
      })}
  </p>
);

export function Readme({ sources }: Props) {
  const badges = sources.map(badgeOf);
  const lines = ["# storefront", "", ABOUT, "", "## Service status", "", ...badges, "", "## Install", "", "```sh", ...INSTALL, "```"];
  const h2 = "mt-6 border-b border-(--line) pb-1.5 text-xl font-semibold";
  return (
    <div className="grid overflow-hidden rounded-xl border lg:grid-cols-2">
      <div className="min-w-0 bg-card max-lg:border-b lg:border-r">
        <p className="flex h-11 items-center border-b">
          <span className="flex h-full items-center gap-2 border-r bg-background px-4 text-[13px]">
            <FileTextIcon className="size-3.5 text-muted-foreground" strokeWidth={1.75} /> README.md
          </span>
        </p>
        <ol className="py-4 font-mono text-[12.5px] leading-[1.65]">
          {lines.map((l, k) => (
            <li key={k} className={cn("flex gap-4 pr-4", k === 6 ? "bg-foreground/[0.07] py-1" : "text-muted-foreground", k > 6 && "max-sm:hidden")}>
              <span aria-hidden className="w-9 shrink-0 text-right text-muted-foreground/70 select-none">
                {k + 1}
              </span>
              <code className="min-w-0 wrap-anywhere">{k === 6 ? <Marked code={l} mark={/(https:[^)]+)/} /> : l}</code>
            </li>
          ))}
        </ol>
      </div>
      <div className={cn("min-w-0", HUB)} style={{ fontFamily: SYSTEM }}>
        <div aria-hidden className="border-b border-(--line) bg-[#f6f8fa] px-5 pt-3.5 text-sm select-none dark:bg-[#010409]">
          <p className="flex items-center gap-2">
            <BookMarkedIcon className="size-4 text-(--quiet)" strokeWidth={1.75} />
            <span>
              your-team <span className="text-(--quiet)">/</span> <b className="font-semibold">storefront</b>
            </span>
          </p>
          <p className="mt-2.5 flex gap-5">
            {([[CodeIcon, "Code"], [CircleDotIcon, "Issues"], [GitPullRequestIcon, "Pull requests"]] as const).map(([Icon, label], k) => (
              <span key={label} className={cn("flex items-center gap-2 border-b-2 pb-2.5 whitespace-nowrap", k ? "border-transparent" : "border-[#fd8c73] font-semibold dark:border-[#f78166]")}>
                <Icon className="size-4 text-(--quiet)" strokeWidth={1.75} /> {label}
              </span>
            ))}
          </p>
        </div>
        <div className="m-5 rounded-md border border-(--line) max-sm:m-3">
          <p aria-hidden className="flex items-center justify-between border-b border-(--line) px-4 text-sm select-none">
            <span className="flex items-center gap-2 border-b-2 border-[#fd8c73] py-2.5 font-semibold dark:border-[#f78166]">
              <BookOpenIcon className="size-4 text-(--quiet)" strokeWidth={1.75} /> README
            </span>
            <PencilIcon className="size-4 text-(--quiet)" strokeWidth={1.75} />
          </p>
          <div className="px-6 pt-5 pb-6 max-sm:px-4">
            <p className="border-b border-(--line) pb-2 text-[28px] leading-tight font-semibold">storefront</p>
            <p className="mt-3">{ABOUT}</p>
            <p className={h2}>Service status</p>
            <div className="mt-4">
              <Badges sources={sources} />
            </div>
            <p className={h2}>Install</p>
            <pre className="mt-4 rounded-md bg-[#f6f8fa] px-4 py-3 font-mono text-[13px] leading-normal dark:bg-[#151b23]">{INSTALL.join("\n")}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}

// The embed code, and a wiki page with the wall it makes. The frame is narrow, so the wall draws its phone layout, as
// /embed does there. It holds as many services as fill the frame's grid: an incident row is about 100 pixels tall.
const PAGES = ["Handbook", "Checkout runbook", "Releases", "Retros"];
const STEPS = ["Check the vendors below", "If one is down, tell support and wait for it", "If none are, page the payments engineer"];
function useEmbed({ sources, results }: Props) {
  const [ref, w] = useWidth();
  const hot = hotOf(sources, results);
  const calm = sources.filter((s) => !hot.includes(s));
  let n = Math.min(8, calm.length);
  while (n > 2 && n % phoneGrid(w, (w * 9) / 16 - hot.length * 100, n).cols) n--;
  const shown = [...hot, ...calm.slice(0, n)];
  return { ref, w, hot, shown, code: shareLinks(codeOf(shown), APP, "/").embed };
}

export function Wiki(p: Props) {
  const { results, tick } = p;
  const { ref, w, hot, shown, code } = useEmbed(p);
  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-xl border">
      <pre className="border-b bg-card px-5 py-4 font-mono text-[12.5px] leading-[1.65] wrap-anywhere whitespace-pre-wrap text-muted-foreground">
        <Marked code={code} mark={/(https:[^"]+)/} />
      </pre>
      <div className="flex flex-1 bg-white text-[#37352f] [--quiet:#787774] dark:bg-[#191919] dark:text-[#e3e2e0] dark:[--quiet:#9b9b9b]" style={{ fontFamily: SYSTEM }}>
        <div aria-hidden className="w-44 shrink-0 bg-[#f8f8f7] px-2 py-3 text-sm text-(--quiet) select-none max-md:hidden dark:bg-[#202020]">
          <p className="flex items-center gap-2 px-2 pb-4 font-medium text-[#37352f] dark:text-[#e3e2e0]">
            <span className="grid size-5 place-items-center rounded-[4px] bg-black/8 text-xs dark:bg-white/12">Y</span> Your team
          </p>
          {PAGES.map((p, k) => (
            <p key={p} className={cn("flex items-center gap-2 rounded-[6px] px-2 py-1.5 whitespace-nowrap", k === 1 && "bg-black/5 font-medium text-[#37352f] dark:bg-white/8 dark:text-[#e3e2e0]")}>
              {k === 1 ? <span className="w-4 text-center text-[13px]">🛒</span> : <FileTextIcon className="size-4" strokeWidth={1.5} />} {p}
            </p>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <p aria-hidden className="flex h-11 items-center gap-1.5 px-4 text-sm whitespace-nowrap select-none">
            <span className="text-(--quiet)">Handbook /</span> <span className="truncate">Checkout runbook</span>
            <span className="ml-auto pl-3">Share</span>
            <StarIcon className="ml-2 size-4 shrink-0" strokeWidth={1.5} />
            <EllipsisIcon className="ml-2 size-4 shrink-0" strokeWidth={1.5} />
          </p>
          <div className="px-12 pt-4 pb-8 max-sm:px-4">
            <p aria-hidden className="text-[40px] leading-none">
              🛒
            </p>
            <p className="mt-3 text-[30px] leading-tight font-bold">Checkout runbook</p>
            <p className="mt-2.5">What to do when payments or shipping labels fail.</p>
            <ul className="mt-3 space-y-1.5">
              {STEPS.map((t) => (
                <li key={t} className="flex items-start gap-2.5">
                  <span aria-hidden className="mt-1 size-4 shrink-0 rounded-[3px] border-[1.5px] border-current opacity-70" /> {t}
                </li>
              ))}
            </ul>
            <div className="relative mt-5">
              <span aria-hidden className="absolute top-2 -left-10 flex text-(--quiet) max-sm:hidden">
                <PlusIcon className="size-4" strokeWidth={1.75} />
                <GripVerticalIcon className="size-4" strokeWidth={1.75} />
              </span>
              <div className="overflow-hidden rounded-[6px] border border-black/15 dark:border-white/18">
                <p className="flex h-8 items-center gap-2 border-b border-black/10 bg-[#f8f8f7] px-3 text-xs text-(--quiet) dark:border-white/12 dark:bg-[#252525]">
                  <GlobeIcon className="size-3.5" strokeWidth={1.75} /> app.statuswire.foo/embed
                </p>
                <div ref={ref} className="flex aspect-video flex-col bg-background font-sans text-foreground">
                  {tick > 0 && w > 0 && <PhoneWall sources={shown} results={results} hot={hot} tick={tick} onOpen={visit} fit />}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// A view link as the answer in a messages app, with the preview such an app draws from the wall's Open Graph tags.
// ponytail: the preview's words are copied from app/layout.tsx; importing it would bring the app's styles with it.
// The same link again, so it is not a second stop for a keyboard or a screen reader.
const Preview = ({ link }: { link: string }) => (
  <a href={link} target="_blank" rel="noopener" tabIndex={-1} aria-hidden className="block w-[85%] max-w-[380px] overflow-hidden rounded-[18px] bg-[#e9e9eb] dark:bg-[#3a3a3c]">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={og.src} width={og.width} height={og.height} alt="" className="h-auto w-full" />
    <span className="block px-3.5 pt-2.5 pb-3 text-[13px]">
      <span className="block font-semibold">statuswire</span>
      <span className="mt-0.5 block">Every status page you depend on, in one place. Free, open source, no account.</span>
      <span className="mt-1 block text-xs text-[#6c6c70] dark:text-[#a1a1a6]">app.statuswire.foo</span>
    </span>
  </a>
);

export function Chat({ sources }: Props) {
  const link = shareLinks(codeOf(sources), APP, "/").view;
  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-xl border bg-white text-black dark:bg-[#1c1c1e] dark:text-white" style={{ fontFamily: SYSTEM }}>
      <div aria-hidden className="flex flex-col items-center gap-1 border-b border-black/10 bg-[#f6f6f6] pt-3 pb-2 text-xs select-none dark:border-white/10 dark:bg-[#2a2a2c]">
        <span className="grid size-10 place-items-center rounded-full bg-linear-to-b from-[#a5abb8] to-[#858a94] text-white">
          <UsersIcon className="size-5" strokeWidth={2} />
        </span>
        On-call
      </div>
      <div className="flex flex-1 flex-col items-end justify-center gap-1 px-4 py-5 text-[15px] leading-[1.35]">
        <p aria-hidden className="mb-2 self-center text-[11px] text-[#85858a] select-none">
          Today
        </p>
        <p className="mb-3 max-w-[85%] self-start rounded-[18px] bg-[#e9e9eb] px-3.5 py-2 dark:bg-[#3a3a3c]">Deploys are stuck. Is one of our vendors down?</p>
        <p className="max-w-[85%] rounded-[18px] bg-[#007aff] px-3.5 py-2 text-white dark:bg-[#0a84ff]">
          They are all on here:{" "}
          <a href={link} target="_blank" rel="noopener" className={cn("rounded-[2px] wrap-anywhere underline underline-offset-2", FOCUS)}>
            {link}
          </a>
        </p>
        <Preview link={link} />
        <p aria-hidden className="pr-1 text-[11px] text-[#85858a] select-none">
          Delivered
        </p>
      </div>
      <div aria-hidden className="flex items-center gap-2.5 px-4 pb-4 text-[15px] text-[#85858a] select-none">
        <PlusIcon className="size-8 shrink-0 rounded-full bg-black/6 p-1.5 dark:bg-white/10" strokeWidth={2} />
        <span className="flex-1 rounded-full border border-black/15 px-3.5 py-1.5 dark:border-white/18">Message</span>
      </div>
    </div>
  );
}

// ---------- the same three, small enough for a tile: what you paste, over what it turns into ----------

// In a wide card of the bento (where.tsx) the drawing's box is gone and its two parts sit in the card's own grid.
export const WIDE = {
  under: "lg:mt-3 lg:mr-2 lg:mb-4 lg:ml-4 lg:self-end lg:rounded-lg lg:border",
  beside: "lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:my-4 lg:mr-4 lg:ml-2 lg:h-auto lg:rounded-lg lg:border",
};

const Pasted = ({ code, mark, className }: { code: string; mark: RegExp; className?: string }) => (
  <pre className={cn("shrink-0 border-b bg-card px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.6] wrap-anywhere whitespace-pre-wrap text-muted-foreground", className)}>
    <Marked code={code} mark={mark} />
  </pre>
);

export function ReadmeSmall({ sources }: Props) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border">
      <Pasted code={badgeOf(sources[0])} mark={/(https:[^)]+)/} />
      <div className={cn("flex flex-1 flex-col justify-center px-4 py-4 max-lg:justify-start lg:px-3.5 lg:py-3", HUB)} style={{ fontFamily: SYSTEM }}>
        <p className="border-b border-(--line) pb-1.5 text-lg leading-tight font-semibold lg:hidden">Service status</p>
        <div className="max-lg:mt-3">
          <Badges sources={sources} small />
        </div>
      </div>
    </div>
  );
}

export function WikiSmall(p: Props) {
  const { ref, w, hot, shown, code } = useEmbed(p);
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border lg:contents">
      <Pasted code={code} mark={/(https:[^"]+)/} className={WIDE.under} />
      <div ref={ref} className={cn("flex min-h-[190px] min-w-0 flex-1 flex-col overflow-hidden bg-background", WIDE.beside)}>
        {p.tick > 0 && w > 0 && <PhoneWall sources={shown} results={p.results} hot={hot} tick={p.tick} onOpen={visit} fit />}
      </div>
    </div>
  );
}

export function ChatSmall({ sources }: Props) {
  const link = shareLinks(codeOf(sources), APP, "/").view;
  // 1: someone types. 2: their question. 3: the answer, with the link.
  const step = useClip([500, 2000, 3600]);
  return (
    <div className="flex h-full flex-col items-end justify-center gap-1 overflow-hidden rounded-lg border bg-white px-3 py-4 text-sm lg:py-3 leading-[1.35] text-black dark:bg-[#1c1c1e] dark:text-white" style={{ fontFamily: SYSTEM }}>
      <div className="relative mb-2 max-w-[90%] self-start lg:mb-1">
        <p className={cn("origin-bottom-left rounded-[16px] bg-[#e9e9eb] px-3 py-1.5 dark:bg-[#3a3a3c]", shown(step > 1, "scale-90"))}>Deploys are stuck. Is one of our vendors down?</p>
        {step === 1 && (
          <span aria-hidden className="absolute bottom-0 left-0 flex gap-1 rounded-full bg-[#e9e9eb] px-3 py-2.5 dark:bg-[#3a3a3c]">
            {[0, 1, 2].map((k) => (
              <span key={k} className="size-1.5 animate-pulse rounded-full bg-[#85858a]" style={{ animationDelay: `${k * 200}ms`, animationDuration: "1s" }} />
            ))}
          </span>
        )}
      </div>
      <p className={cn("max-w-[90%] origin-bottom-right rounded-[16px] bg-[#007aff] px-3 py-1.5 text-white dark:bg-[#0a84ff]", shown(step > 2, "translate-y-2 scale-95"))}>
        They are all on here:{" "}
        <a href={link} target="_blank" rel="noopener" className={cn("rounded-[2px] wrap-anywhere underline underline-offset-2", FOCUS)}>
          {link}
        </a>
      </p>
      {/* No room for it in the bento's small card. The full size has it. */}
      <div className={cn("flex w-full justify-end lg:hidden", shown(step > 2, "translate-y-2"))}>
        <Preview link={link} />
      </div>
    </div>
  );
}
