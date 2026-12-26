"use client";

// The alert tiles of "Put it where your team already looks" (where.tsx): one real incident that ended recently, as the messages statuswire posts for it
// (site/lib/alert-message.ts), in a drawing of each app. Their colours stay inside the drawings. The sidebars and message
// boxes are only scenery, hidden from assistive tech. The first vendor in the pool, latest first, whose last incident
// went through three stages with text is used; most of the time that is one or two requests, made when the section is
// near the screen. The third drawing is the body any other webhook gets. Vendor text is rendered as text only.
import { ChevronDownIcon, ExternalLinkIcon, HashIcon, PlusIcon } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { Skeleton } from "@/components/ui/skeleton";
import { ago, Logo, utcDay, utcTime } from "@/components/wall";
import type { Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import { shown, Thread, useClip } from "~/components/clip";
import { Json } from "~/components/json";
import { duration, headline, type Stage, stages, state, webhook } from "~/lib/alert-message";
import { loadPast, type Past, type Snapshot } from "~/lib/feed";
import { useNear } from "~/lib/near";

const WALL = "https://app.statuswire.foo/";
const CHANNELS = ["general", "on-call", "deploys", "vendors"];
export type Told = { source: Source; event: Past; steps: Stage[] };

async function find(pool: Source[], now: Snapshot): Promise<Told | null> {
  const ended = (s: Source) => Date.parse(now.vendors[s.id]?.last?.at ?? "") || 0;
  let best: Told | null = null;
  for (const source of pool.toSorted((a, b) => ended(b) - ended(a))) {
    const past = await loadPast(source.id).catch(() => [] as Past[]);
    for (const event of past.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
      const steps = stages(event);
      if (steps.length > (best?.steps.length ?? 0)) best = { source, event, steps };
      if (steps.length > 2) return best;
    }
  }
  return best;
}

const day = (t: number) => utcDay(new Date(t));
const time = (t: number) => utcTime(new Date(t));
const from = (s: Source) => `From ${s.name}'s status page · statuswire`;

function A({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  if (!/^https:\/\//.test(href)) return <span className={className}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener" className={cn("rounded-[2px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-current", className)}>
      {children}
    </a>
  );
}

// ---------- Slack ----------

const S_LINK = "text-[#1d9bd1]";

function SlackMessage({ told: { source, event }, step }: { told: Told; step: Stage }) {
  const { word, color } = state(step.phase);
  return (
    <li className="flex gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-white">
        <BrandMark className="dark:text-[#171717]" />
      </span>
      <div className="min-w-0 flex-1 text-[15px] leading-[1.47]">
        <p className="flex items-center gap-1.5 leading-tight">
          <span className="font-bold text-white">statuswire</span>
          <span className="rounded-[2px] bg-white/13 px-1 text-[10px] leading-[14px] font-bold text-[#d1d2d3]">APP</span>
          <span className="text-xs text-[#ababad]">{time(step.at)}</span>
        </p>
        <p className="wrap-anywhere">
          {headline(source.name, step)}: {event.title}
        </p>
        <div className="mt-1.5 flex gap-3">
          <span className="w-1 shrink-0 rounded-full" style={{ background: color }} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="flex items-center gap-2 text-[13px] text-[#ababad]">
              <Logo source={source} small />
              <span>
                <b>{source.name}</b> &nbsp;·&nbsp; {word}
              </span>
            </p>
            <div className="wrap-anywhere">
              <A href={event.link} className={cn(S_LINK, "font-bold")}>
                {event.title}
              </A>
              <p>{step.text}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4">
              <div>
                <dt className="font-bold">Started</dt>
                <dd>
                  {day(step.start)} at {time(step.start)}
                </dd>
              </div>
              {step.end != null && (
                <div>
                  <dt className="font-bold">Duration</dt>
                  <dd>{duration(step.end - step.start)}</dd>
                </div>
              )}
            </dl>
            <p className="text-[13px] text-[#ababad]">
              {step.timeline.map((t, k) => (
                <Fragment key={t.at}>
                  {k > 0 && " → "}
                  <span className="whitespace-nowrap">
                    {t.word} {time(t.at)}
                  </span>
                </Fragment>
              ))}
            </p>
            <p className="text-[13px] text-[#ababad]">
              <A href={source.page} className={S_LINK}>
                {source.name} status page
              </A>
              {" \u2002·\u2002 "}
              <A href={WALL} className={S_LINK}>
                Open your wall
              </A>
              {` \u2002·\u2002 ${from(source)} \u2002·\u2002 `}
              <span className={S_LINK}>Stop these alerts</span>
            </p>
          </div>
        </div>
      </div>
    </li>
  );
}

// The first and last messages in full, and those between as one line, so the window stays about as tall as Discord's.
function Slack({ told }: { told?: Told | null }) {
  const between = told?.steps.slice(1, -1) ?? [];
  return (
    <div className="flex flex-1 overflow-hidden rounded-[10px] border border-black/40 bg-[#1a1d21] text-[#d1d2d3]" style={{ fontFamily: 'Lato, "Helvetica Neue", Arial, sans-serif' }}>
      <div aria-hidden className="w-28 shrink-0 bg-[#350d36] py-3 text-[15px] text-[#cfc3cf] select-none max-sm:hidden">
        <p className="flex items-center gap-1 px-3 pb-4 font-bold whitespace-nowrap text-white">
          Your team <ChevronDownIcon className="size-4" strokeWidth={2} />
        </p>
        <p className="px-3 pb-1.5 text-[13px]">Channels</p>
        {CHANNELS.map((c) => (
          <p key={c} className={cn("mx-1.5 flex items-center gap-2 rounded-[6px] px-1.5 py-1 leading-5", c === "vendors" && "bg-[#1164a3] text-white")}>
            <HashIcon className="size-3.5 shrink-0" strokeWidth={2} /> {c}
          </p>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="flex h-12 items-center gap-1 border-b border-white/10 px-4 text-[17px] font-bold text-white">
          <HashIcon className="size-4" strokeWidth={2.25} /> vendors
        </p>
        <ul className="flex min-h-[460px] flex-1 flex-col justify-evenly gap-3 px-4 py-3">
          {told ? (
            <>
              <SlackMessage told={told} step={told.steps[0]} />
              {between.length > 0 && (
                <li className="flex items-center gap-3 text-[13px] text-[#ababad] before:h-px before:flex-1 before:bg-white/10 after:h-px after:flex-1 after:bg-white/10">
                  <span className="text-center">
                    {between.length} more {between.length === 1 ? "message" : "messages"}: {between.map((s) => `${state(s.phase).word}, ${time(s.at)}`).join("; ")}
                  </span>
                </li>
              )}
              <SlackMessage told={told} step={told.steps.at(-1)!} />
            </>
          ) : (
            <Waiting />
          )}
        </ul>
        <div aria-hidden className="mx-4 mb-4 rounded-[8px] border border-white/20 flex items-center gap-2.5 px-3 py-2 text-[15px] text-[#8d8e90] select-none">
          <PlusIcon className="size-5 rounded-full bg-white/10 p-0.5" strokeWidth={2} /> Message #vendors
        </div>
      </div>
    </div>
  );
}

// ---------- Discord ----------

const D_LINK = "text-[#00a8fc]";

function DiscordMessage({ at, edited, children }: { at: number; edited?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-4 max-sm:gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white">
        <BrandMark className="dark:text-[#171717]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-base leading-snug">
          <span className="font-medium text-[#f2f3f5]">statuswire</span>
          <span className="rounded-[4px] bg-[#5865f2] px-1 text-[10px] leading-[15px] font-semibold text-white">APP</span>
          <span className="text-xs text-[#949ba4]">{time(at)}</span>
        </p>
        {edited && <p className="text-[10px] leading-4 text-[#949ba4]">(edited)</p>}
        {children}
      </div>
    </li>
  );
}

const Embed = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <div className="mt-1 max-w-[520px] rounded-[4px] border-l-4 bg-[#2b2d31] py-3 pr-4 pl-3 text-sm leading-[1.3] wrap-anywhere" style={{ borderColor: color }}>
    {children}
  </div>
);
const Foot = ({ source, at }: { source: Source; at: number }) => (
  <p className="mt-3 text-xs">
    {from(source)} • {day(at)}, {time(at)}
  </p>
);
const Field = ({ name, wide, children }: { name: string; wide?: boolean; children: React.ReactNode }) => (
  <div className={cn(wide && "col-span-full")}>
    <dt className="font-semibold text-[#f2f3f5]">{name}</dt>
    <dd className="mt-0.5">{children}</dd>
  </div>
);

function Discord({ told, tick }: { told?: Told | null; tick: number }) {
  const end = told?.steps.at(-1);
  return (
    <div className="flex flex-1 overflow-hidden rounded-[10px] border border-black/40 bg-[#313338] text-[#dbdee1]" style={{ fontFamily: '"gg sans", "Noto Sans", "Helvetica Neue", Arial, sans-serif' }}>
      <div aria-hidden className="w-28 shrink-0 bg-[#2b2d31] text-[15px] text-[#949ba4] select-none max-sm:hidden">
        <p className="flex h-12 items-center justify-between border-b border-black/30 px-3 font-semibold whitespace-nowrap text-[#f2f3f5]">
          Your team <ChevronDownIcon className="size-4" strokeWidth={2} />
        </p>
        <p className="px-3 pt-4 pb-1.5 text-xs font-semibold">Text channels</p>
        {CHANNELS.map((c) => (
          <p key={c} className={cn("mx-1.5 flex items-center gap-1.5 rounded-[4px] px-1.5 py-1.5 leading-5", c === "vendors" && "bg-[#404249] text-white")}>
            <HashIcon className="size-4 shrink-0" strokeWidth={2} /> {c}
          </p>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="flex h-12 items-center gap-2 border-b border-black/30 px-4 text-base font-semibold text-[#f2f3f5]">
          <HashIcon className="size-5 text-[#80848e]" strokeWidth={2} /> vendors
        </p>
        <ul className="flex min-h-[460px] flex-1 flex-col justify-evenly gap-5 px-4 py-5">
          {told && end ? (
            <>
              <DiscordMessage at={told.steps[0].at} edited={told.steps.length > 1}>
                <Embed color={state(end.phase).color}>
                  <p className="flex items-center gap-2 font-semibold text-[#f2f3f5]">
                    <Logo source={told.source} small />
                    <A href={told.source.page}>
                      {told.source.name} · {state(end.phase).word}
                    </A>
                  </p>
                  <A href={told.event.link} className={cn(D_LINK, "mt-2 block text-base font-semibold")}>
                    {told.event.title}
                  </A>
                  <p className="mt-2">{end.text}</p>
                  <p className={cn(D_LINK, "mt-4")}>Stop these alerts</p>
                  <dl className="mt-3 grid grid-cols-[auto_1fr_auto] gap-x-5 gap-y-3 max-sm:grid-cols-2">
                    <Field name="Status">{state(end.phase).word}</Field>
                    <Field name="Started">
                      {day(end.start)}, {time(end.start)} ({ago(new Date(end.start), tick)})
                    </Field>
                    <Field name="Duration">{duration(end.end! - end.start)}</Field>
                    <Field name="Timeline" wide>
                      {end.timeline.map((t, k) => (
                        <Fragment key={t.at}>
                          {k > 0 && " → "}
                          <span className="whitespace-nowrap">
                            {t.word} {time(t.at)}
                          </span>
                        </Fragment>
                      ))}
                    </Field>
                  </dl>
                  <Foot source={told.source} at={end.at} />
                </Embed>
                <p className="mt-1.5 flex flex-wrap gap-2 text-sm font-medium text-white">
                  {[
                    [told.source.page, `${told.source.name} status page`],
                    [WALL, "Open your wall"],
                  ].map(([href, label]) => (
                    <A key={label} href={href} className="inline-flex h-8 items-center gap-2 rounded-[4px] bg-[#4e5058] px-3.5 hover:bg-[#6d6f78] hover:no-underline">
                      {label} <ExternalLinkIcon className="size-3.5" strokeWidth={2} />
                    </A>
                  ))}
                </p>
              </DiscordMessage>
              <DiscordMessage at={end.at}>
                <Embed color={state(end.phase).color}>
                  <p className="text-base font-semibold text-[#f2f3f5]">{headline(told.source.name, end)}</p>
                  <A href={told.event.link} className={cn(D_LINK, "mt-2 block")}>
                    {told.event.title}
                  </A>
                  <Foot source={told.source} at={end.at} />
                </Embed>
              </DiscordMessage>
            </>
          ) : (
            <Waiting />
          )}
        </ul>
        <div aria-hidden className="mx-4 mb-5 flex items-center gap-3 rounded-[8px] bg-[#383a40] px-3.5 py-2.5 text-[15px] text-[#80848e] select-none">
          <PlusIcon className="size-5 rounded-full bg-[#b5bac1] p-0.5 text-[#383a40]" strokeWidth={3} /> Message #vendors
        </div>
      </div>
    </div>
  );
}

const Waiting = () => (
  <li className="flex flex-col gap-3" aria-label="Loading">
    <Skeleton className="h-4 w-1/3 bg-white/10" />
    <Skeleton className="h-4 w-full bg-white/10" />
    <Skeleton className="h-4 w-2/3 bg-white/10" />
  </li>
);

const Failed = () => <p className="text-muted-foreground">The feed could not be read just now. Try again in a minute.</p>;

// Found once, when `ref` is near the screen: the incident is over, so nothing about it changes. Null when the feed could not be read.
export function useTold(pool: Source[], now?: Snapshot) {
  const [ref, near] = useNear();
  const [told, setTold] = useState<Told | null>();
  const ready = near && !!now;
  useEffect(() => {
    if (ready) find(pool, now!).then(setTold);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pool` and `now` are rebuilt with every snapshot
  }, [ready]);
  return [ref, told] as const;
}

type P = { told?: Told | null; tick: number };

// ---------- full size ----------

const FULL = {
  slack: ({ told }: P) => <Slack told={told} />,
  discord: ({ told, tick }: P) => <Discord told={told} tick={tick} />,
  webhook: ({ told }: P) => (told ? <Json value={webhook(told.source, told.event, told.steps.at(-1)!, `${WALL}alerts#stop=…`)} className="border-l-2 pl-5" /> : <Skeleton className="h-40 w-full" />),
};

export function AlertFull({ to, ...p }: P & { to: keyof typeof FULL }) {
  if (p.told === null) return <Failed />;
  const Drawing = FULL[to];
  return (
    <>
      <div className="flex">
        <div className="flex min-w-0 flex-1">
          <Drawing {...p} />
        </div>
      </div>
      {p.told && (
        <p className="mt-4 text-sm text-muted-foreground">
          A real {p.told.source.name} incident from {day(p.told.steps[0].start)}, and what statuswire would have posted. Drawn for this page, not {to === "webhook" ? "a request that was sent" : "screenshots"}.
        </p>
      )}
    </>
  );
}

// ---------- small enough for a tile: the same incident, its first and last message. In the bento, where Slack's card is
// tall, also the latest ones between ----------

const App = ({ round }: { round?: boolean }) => (
  <span className={cn("grid size-7 shrink-0 place-items-center bg-white", round ? "rounded-full" : "rounded-[6px]")}>
    <BrandMark className="dark:text-[#171717]" />
  </span>
);

function SlackSmall({ told }: P) {
  const steps = told ? [told.steps[0], ...told.steps.slice(1, -1).slice(-2), told.steps.at(-1)!] : [];
  const step = useClip([400, 1700, 3000, 4300].slice(0, steps.length), !!told);
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-black/40 bg-[#1a1d21] text-[13px] leading-[1.45] text-[#d1d2d3]" style={{ fontFamily: 'Lato, "Helvetica Neue", Arial, sans-serif' }}>
      <p className="flex items-center gap-1 border-b border-white/10 px-3.5 py-2.5 text-[15px] font-bold text-white">
        <HashIcon className="size-3.5" strokeWidth={2.25} /> vendors
      </p>
      <Thread className="flex flex-1 flex-col justify-evenly gap-3 px-3.5 py-3">
        {told ? (
          steps.map((s, k, all) => (
            <li key={s.at} data-on={step > k} className={cn("flex gap-2.5", shown(step > k, ""), k > 0 && k < all.length - 1 && "max-lg:hidden")}>
              <App />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <p>
                  <b className="text-white">statuswire</b> <span className="text-xs text-[#ababad]">{time(s.at)}</span>
                </p>
                <p>{headline(told.source.name, s)}</p>
                <div className="mt-1 flex gap-2.5">
                  <span className="w-1 shrink-0 rounded-full" style={{ background: state(s.phase).color }} />
                  <div className="min-w-0">
                    <A href={told.event.link} className={cn(S_LINK, "line-clamp-2 font-bold lg:line-clamp-1")}>
                      {told.event.title}
                    </A>
                    <p className="line-clamp-2">{s.text}</p>
                  </div>
                </div>
              </div>
            </li>
          ))
        ) : (
          <Waiting />
        )}
      </Thread>
    </div>
  );
}

// The first message is edited at each stage, as the real one is, and then the short one comes.
function DiscordSmall({ told }: P) {
  const end = told?.steps.at(-1);
  const n = end?.timeline.length ?? 1;
  const each = Math.min(1000, 4000 / n);
  const step = useClip([...Array.from({ length: n }, (_, k) => 700 + k * each), 700 + n * each], !!told);
  const now = end?.timeline[Math.max(0, Math.min(step, n) - 1)];
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-black/40 bg-[#313338] text-[13px] leading-[1.4] text-[#dbdee1]" style={{ fontFamily: '"gg sans", "Noto Sans", "Helvetica Neue", Arial, sans-serif' }}>
      <p className="flex items-center gap-1.5 border-b border-black/30 px-3.5 py-2.5 text-[15px] font-semibold text-[#f2f3f5]">
        <HashIcon className="size-4 text-[#80848e]" strokeWidth={2} /> vendors
      </p>
      <Thread className="flex flex-1 flex-col justify-evenly gap-3 px-3.5 py-3">
        {told && end && now ? (
          <>
            <li data-on={step > 0} className={cn("flex gap-2.5", shown(step > 0, ""))}>
              <App round />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <p>
                  <span className="font-medium text-[#f2f3f5]">statuswire</span> <span className="text-xs text-[#949ba4]">{time(told.steps[0].at)} <span className={cn(step < 2 && "opacity-0")}>(edited)</span></span>
                </p>
                <div className="mt-1 rounded-[4px] border-l-4 bg-[#2b2d31] px-3 py-2.5" style={{ borderColor: state(now.word).color }}>
                  <p className="font-semibold text-[#f2f3f5]">
                    {told.source.name} · {now.word}
                  </p>
                  <A href={told.event.link} className={cn(D_LINK, "mt-1 line-clamp-2 font-semibold")}>
                    {told.event.title}
                  </A>
                  <p className="mt-1.5">
                    {end.timeline.map((t, k) => (
                      <Fragment key={t.at}>
                        {k > 0 && <span className={cn(step <= k && "opacity-0")}> → </span>}
                        <span className={cn("whitespace-nowrap", step <= k && "opacity-0")}>
                          {t.word} {time(t.at)}
                        </span>
                      </Fragment>
                    ))}
                  </p>
                </div>
              </div>
            </li>
            <li data-on={step > n} className={cn("flex gap-2.5", shown(step > n, ""))}>
              <App round />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <p>
                  <span className="font-medium text-[#f2f3f5]">statuswire</span> <span className="text-xs text-[#949ba4]">{time(end.at)}</span>
                </p>
                <p className="mt-1 rounded-[4px] border-l-4 bg-[#2b2d31] px-3 py-2 font-semibold text-[#f2f3f5]" style={{ borderColor: state(end.phase).color }}>
                  {headline(told.source.name, end)}
                </p>
              </div>
            </li>
          </>
        ) : (
          <Waiting />
        )}
      </Thread>
    </div>
  );
}

// The start of the body, fading out at the bottom: the full size has it all.
function WebhookSmall({ told }: P) {
  return (
    <div className="relative h-full overflow-hidden rounded-lg border bg-background">
      <div className="absolute inset-0 mask-b-from-70% px-3.5 py-3">
        {told ? <Json value={webhook(told.source, told.event, told.steps.at(-1)!, `${WALL}alerts#stop=…`)} className="text-[11.5px] leading-[1.6]" /> : <Skeleton className="h-24 w-full" />}
      </div>
    </div>
  );
}

const SMALL = { slack: SlackSmall, discord: DiscordSmall, webhook: WebhookSmall };
export function AlertSmall({ to, ...p }: P & { to: keyof typeof SMALL }) {
  if (p.told === null) return <Failed />;
  const Drawing = SMALL[to];
  return <Drawing {...p} />;
}
