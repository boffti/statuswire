"use client";

// The wall's own pieces: tiles, the incident card, the timelines and the hover cards.
// Shared by the dashboard (app/page.tsx) and the landing page (site/), so both draw a service the same way.
import { ClockIcon, GripHorizontalIcon } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useState } from "react";
import { useSortable } from "@dnd-kit/react/sortable";
import logoSheet from "@/components/logo-sheet.webp";
import { Badge } from "@/components/ui/badge";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "@/components/ui/preview-card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Source } from "@/lib/feeds";
import { failedEarly, logoUrl } from "@/lib/logo";
import SHEET from "@/lib/logo-sheet.json";
import { type Health, type PartStatus } from "@/lib/health";
import { currentState, type Feed, type Item, type State } from "@/lib/parse";
import { isLongRunning, justResolved, openIncidents, quietFor, wallState } from "@/lib/wall";
import { cn } from "@/lib/utils";
import { crowdLine, listLine, ownLine, togetherLine, type Crowd, type Together } from "@/lib/correlate";

export const DAYS = 30;
export const DAY_MS = 86_400_000;

// `stale`: the last read failed (offline) and `feed` is an older one, kept so the card does not go blank.
export type Result = { feed?: Feed; health?: Health | null; error?: string; loading: boolean; pinned?: boolean; partial?: boolean; stale?: boolean };

// ---------- formatting ----------

export const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function ago(d: Date, now: number) {
  const s = (d.getTime() - now) / 1000;
  for (const [unit, n] of [["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  }
  return "just now";
}
export const utcTime = (d: Date) => `${d.toISOString().slice(11, 16)} UTC`;
export const utcDay = (d: Date) => d.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

// ---------- signal light: the one animated thing, only when something is live ----------

export const SIG: Record<State, string> = { ok: "bg-sig-ok", incident: "bg-sig-down", maintenance: "bg-sig-maint" };
export const LABEL: Record<State, string> = { ok: "Operational", incident: "Incident", maintenance: "Maintenance" };

export function Signal({ state, live, className }: { state: State; live?: boolean; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-2 shrink-0 rounded-full", SIG[state], className)}>
      {live && state === "incident" && (
        <span className={cn("absolute inset-0 rounded-full [animation:signal_1.6s_var(--ease-out-soft)_infinite]", SIG[state])} />
      )}
    </span>
  );
}


export type Box = { w: number; h: number };

// ---------- 30-day strip ----------

// The one hover treatment in the app: a styled card, never the browser's own tooltip.
export function Hint({ render, children, className }: { render: React.ReactElement; children: React.ReactNode; className?: string }) {
  return (
    <PreviewCard>
      <PreviewCardTrigger delay={80} closeDelay={60} render={render} />
      <PreviewCardPopup sideOffset={10} className={cn("w-auto max-w-80 flex-col gap-1.5 p-3 text-left text-xs text-pretty", className)}>
        {children}
      </PreviewCardPopup>
    </PreviewCard>
  );
}

// ---------- services naming the same provider (lib/correlate.ts) ----------

// Overlapping logos, at most `max`, then "+N".
export function LogoStack({ services, max = 5 }: { services: { source: Source }[]; max?: number }) {
  const more = services.length - max;
  return (
    <span className="flex shrink-0 -space-x-1">
      {services.slice(0, max).map((s) => (
        <span key={s.source.id} className="rounded ring-1 ring-background">
          <Logo source={s.source} small />
        </span>
      ))}
      {more > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded bg-muted px-1 text-[10px] font-medium text-foreground ring-1 ring-background">+{more}</span>}
    </span>
  );
}

type Member = Together<Source>["services"][number];

// Each service in a hover card: logo, name and its incident's title.
function MemberList({ services }: { services: Member[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {services.map((s) => (
        <li key={s.source.id} className="flex items-start gap-2">
          <span className="mt-px">
            <Logo source={s.source} small />
          </span>
          <span className="min-w-0">
            <span className="font-medium text-foreground">{s.name}</span>
            <span className="line-clamp-2 text-muted-foreground">{s.title}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const SOURCE_NOTE = "From each service's own status page. statuswire reports what they wrote, not what started it.";

// On the provider's own card: every other service with an open incident naming it, on the wall or anywhere in the
// catalogue (the feed service's snapshot, titles only). The number is how many; hovering lists them.
// `listed`: the wall's services that list the provider, shown as one more line; empty when none or unknown.
export type Named = { upstream: string; services: Member[]; wall: Set<string>; listed?: Listed[] };
const LIST_MAX = 12;
export function NamedBy({ named }: { named: Named }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {named.services.length > 0 && <NamedByStack named={named} />}
      {!!named.listed?.length && <ListingLine upstream={named.upstream} listed={named.listed} />}
    </span>
  );
}
function NamedByStack({ named: { upstream, services, wall } }: { named: Named }) {
  const mine = services.filter((s) => wall.has(s.source.id)).length;
  return (
    <Hint
      render={
        <span className="inline-flex w-fit cursor-default items-center gap-2 text-xs text-muted-foreground" tabIndex={0} onClick={(e) => e.stopPropagation()}>
          Named by <LogoStack services={services} /> <span className="font-mono font-medium text-foreground tabular-nums">{services.length}</span>
        </span>
      }
      className="w-80 gap-2 p-3.5"
    >
      <p className="text-[13px] font-medium text-foreground">
        {services.length} {services.length === 1 ? "service names" : "services name"} {upstream} in an open incident
      </p>
      <p className="-mt-1 text-[11px] text-muted-foreground">{mine ? `${mine} on your wall, ${services.length - mine} elsewhere in the catalogue` : "None on your wall; all from the catalogue"}</p>
      <MemberList services={services.slice(0, LIST_MAX)} />
      {services.length > LIST_MAX && <p className="text-[11px] text-muted-foreground">and {services.length - LIST_MAX} more</p>}
      <p className="border-t pt-2 text-[11px] text-muted-foreground">
        From each service&apos;s own status page; for services not on your wall, from their incident titles only. statuswire reports what they wrote, not what started it.
      </p>
    </Hint>
  );
}

// The provider when it is not an incident card on the wall: the services that reported incidents together, in one
// card under its name, one row each. Clicking a row opens that service.
export function GroupCard({ t, host, tick, onOpen, crowd }: { t: Together<Source>; host: Source; tick: number; onOpen: (s: Source) => void; crowd?: CrowdView }) {
  return (
    <div className={cn("relative flex min-w-0 flex-col gap-3 bg-background p-4 lg:basis-[480px] lg:grow-[2]", HOT)}>
      <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />
      <div className="flex items-center gap-2.5">
        <Logo source={host} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-medium tracking-tight">{t.upstream}</p>
          <p className="text-xs text-muted-foreground">{togetherLine(t)}</p>
        </div>
        <Hint render={<span className="shrink-0 cursor-default" tabIndex={0}><LogoStack services={t.services} /></span>} className="w-80 gap-2 p-3.5">
          <MemberList services={t.services} />
          <p className="border-t pt-2 text-[11px] text-muted-foreground">
            {SOURCE_NOTE}
          </p>
        </Hint>
      </div>
      {crowd && <CrowdLines c={crowd} tick={tick} />}
      <ul className="flex flex-col border-t">
        {t.services.map((s) => (
          <li key={s.source.id} className="border-b">
            <button type="button" onClick={() => onOpen(s.source)} className="flex w-full min-w-0 items-center gap-2.5 py-2 text-left transition-colors duration-150 hover:bg-card">
              <Signal state="incident" />
              <Logo source={s.source} small />
              <span className="w-24 shrink-0 truncate text-sm font-medium">{s.name}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-secondary-foreground">{s.title}</span>
              <span className="w-16 shrink-0 text-right font-mono text-xs text-sig-down tabular-nums">{dur(tick - s.start)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- many companies naming one provider ----------

// A service on the wall that lists the provider, from the feed service's dependency map: the vendor's own words, the
// page they are on, and when statuswire read it.
export type Listed = { source: Source; says: string; url: string; checked: string };
// One provider named by several companies' incidents: the crowd, the provider's own card source, whether its own page
// shows an incident (undefined when the wall cannot tell), and the wall's services that list it.
export type CrowdView = { crowd: Crowd<Source>; host: Source; reports?: boolean; listed: Listed[] };

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

// "N of your services list X as a provider", and on hover each one in its own words with where and when it was read.
function ListingLine({ upstream, listed }: { upstream: string; listed: Listed[] }) {
  return (
    <Hint
      render={
        <span className="w-fit cursor-default text-xs text-muted-foreground underline decoration-dotted underline-offset-[3px]" tabIndex={0} onClick={(e) => e.stopPropagation()}>
          {listLine(upstream, listed.length)}
        </span>
      }
      className="w-80 gap-2 p-3.5"
    >
      <p className="text-[13px] font-medium text-foreground">{listLine(upstream, listed.length)}</p>
      <ul className="flex flex-col gap-2">
        {listed.map((l) => (
          <li key={l.source.id} className="flex items-start gap-2">
            <span className="mt-px">
              <Logo source={l.source} small />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-foreground">{l.source.name}</span>
              <span className="line-clamp-2 text-muted-foreground">&ldquo;{l.says}&rdquo;</span>
              <a href={l.url} target="_blank" rel="noreferrer" className="w-fit text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
                {hostOf(l.url)}, read {l.checked}
              </a>
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t pt-2 text-[11px] text-muted-foreground">From each vendor&apos;s own list of providers or its own docs, as statuswire last read them.</p>
    </Hint>
  );
}

// The services naming the provider, on hover: their words, when their incident started, and their status page.
function Namers({ crowd, tick, children }: { crowd: Crowd<Source>; tick: number; children: React.ReactElement }) {
  return (
    <Hint render={children} className="w-80 gap-2 p-3.5">
      <p className="text-[13px] font-medium text-foreground">{crowdLine(crowd)}</p>
      <ul className="flex flex-col gap-2">
        {crowd.services.slice(0, LIST_MAX).map((s) => (
          <li key={s.source.id} className="flex items-start gap-2">
            <span className="mt-px">
              <Logo source={s.source} small />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-foreground">{s.name}</span>
              <span className="line-clamp-3 text-muted-foreground">&ldquo;{s.words}&rdquo;</span>
              <span className="text-[11px] text-muted-foreground">
                Started {utcTime(new Date(s.start))}, {ago(new Date(s.start), tick)}
                {(s.link || s.source.page) && (
                  <>
                    {" · "}
                    <a href={s.link || s.source.page} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
                      status page
                    </a>
                  </>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {crowd.services.length > LIST_MAX && <p className="text-[11px] text-muted-foreground">and {crowd.services.length - LIST_MAX} more</p>}
      <p className="border-t pt-2 text-[11px] text-muted-foreground">
        From each service&apos;s own status page; for services not on your wall, from their incident titles only. statuswire reports what they wrote, not what started it.
      </p>
    </Hint>
  );
}

// The lines a crowd adds to a card that already names the provider (the on-wall group card).
function CrowdLines({ c, tick }: { c: CrowdView; tick: number }) {
  const own = ownLine(c.crowd.upstream, c.reports);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <Namers crowd={c.crowd} tick={tick}>
        <span className="cursor-default underline decoration-dotted underline-offset-[3px]" tabIndex={0}>{crowdLine(c.crowd)}</span>
      </Namers>
      {own && <span>{own}</span>}
      {c.listed.length > 0 && <ListingLine upstream={c.crowd.upstream} listed={c.listed} />}
    </div>
  );
}

// Its own card when nothing else on the wall speaks for the provider. Not an incident card: no red, no signal light,
// and it counts toward nothing.
export function CrowdCard({ c, tick }: { c: CrowdView; tick: number }) {
  const own = ownLine(c.crowd.upstream, c.reports);
  return (
    <div className="flex min-w-0 flex-col gap-2.5 bg-background p-4 lg:basis-80 lg:grow">
      <div className="flex items-center gap-2.5">
        <Logo source={c.host} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-medium tracking-tight">{c.crowd.upstream}</p>
          <p className="text-xs text-muted-foreground">{crowdLine(c.crowd)}</p>
        </div>
        <Namers crowd={c.crowd} tick={tick}>
          <span className="shrink-0 cursor-default" tabIndex={0}>
            <LogoStack services={c.crowd.services} />
          </span>
        </Namers>
      </div>
      <div className="flex flex-col gap-1 border-t pt-2.5">
        <Badge variant="outline" size="sm" className="w-fit">Named in other services&apos; incidents</Badge>
        {own && <p className="text-sm text-secondary-foreground">{own}</p>}
        {c.listed.length > 0 && <ListingLine upstream={c.crowd.upstream} listed={c.listed} />}
      </div>
    </div>
  );
}

export type Day = { start: number; items: Item[]; covered: boolean };

export function buildDays(items: Item[], now: number): Day[] {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const oldest = items.length ? Math.min(...items.map((i) => i.date.getTime())) : now;
  return Array.from({ length: DAYS }, (_, k) => {
    const start = today - (DAYS - 1 - k) * DAY_MS;
    return {
      start,
      items: items.filter((i) => !i.upcoming && i.date.getTime() >= start && i.date.getTime() < start + DAY_MS),
      // ponytail: feeds hold their last ~25-60 events, so days before the oldest one are "no data", not "fine"
      covered: start + DAY_MS > oldest,
    };
  });
}

export function Strip({ items, now, className }: { items: Item[]; now: number; className?: string }) {
  return (
    <div className={cn("flex items-stretch gap-[2px]", className)} role="img" aria-label={`${DAYS}-day history`}>
      {buildDays(items, now).map((d) => {
        const inc = d.items.find((i) => i.kind === "incident");
        const maint = d.items.find((i) => i.kind === "maintenance");
        const tone = !d.covered
          ? "bg-tick-empty"
          : inc
            ? inc.state === "incident"
              ? "bg-sig-down"
              : "bg-sig-down/35"
            : maint
              ? "bg-sig-maint/45"
              : "bg-tick";
        return (
          <Hint key={d.start} className="w-72" render={<span className={cn("min-w-[2px] flex-1 rounded-[2px] transition-[filter] duration-150 hover:brightness-150", tone)} />}>
            <p className="font-mono text-[11px] text-muted-foreground tabular-nums">{utcDay(new Date(d.start))}</p>
            {!d.covered ? (
              <p className="text-secondary-foreground">The feed doesn’t go back this far</p>
            ) : d.items.length === 0 ? (
              <p className="text-secondary-foreground">Nothing reported</p>
            ) : (
              <ul className="space-y-1.5">
                {d.items.slice(0, 4).map((i) => {
                  const span = i.end ? i.end.getTime() - i.start.getTime() : 0;
                  return (
                    <li key={itemKey(i)} className="flex items-baseline gap-2">
                      <span className={cn("size-1.5 shrink-0 translate-y-[-1px] rounded-full", i.kind === "maintenance" ? "bg-sig-maint" : i.kind === "notice" ? "bg-muted-foreground/50" : "bg-sig-down")} />
                      <span className="line-clamp-2 text-[13px] leading-snug">{i.title}</span>
                      {span > 60_000 && <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{dur(span)}</span>}
                    </li>
                  );
                })}
                {d.items.length > 4 && <li className="text-muted-foreground">and {d.items.length - 4} more</li>}
              </ul>
            )}
          </Hint>
        );
      })}
    </div>
  );
}

// ---------- 7-day lanes: one per tile, and one for all services so outages that hit several at once stand out ----------

export const TL_PAST = 7 * DAY_MS;
export const TL_FUTURE = 48 * 3_600_000; // two days ahead, for planned maintenance
export const POINT_PAD = 15 * 60_000; // feeds with a single time per incident: treat it as ±15 min

export type Bar = { i: Item; from: number; to: number };

export const tlPct = (t: number, now: number) => {
  const from = now - TL_PAST;
  const to = now + TL_FUTURE;
  return ((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100;
};

export function barsFor(items: Item[], now: number): Bar[] {
  return items
    .filter((i) => i.kind !== "notice")
    .map((i) => {
      const start = i.upcoming ? i.date.getTime() : i.start.getTime();
      const end = i.upcoming ? start + 2 * 3_600_000 : (i.end?.getTime() ?? now);
      const point = !i.upcoming && end - start < 60_000;
      return { i, from: point ? start - POINT_PAD : start, to: point ? end + POINT_PAD : end };
    })
    .filter((b) => b.to >= now - TL_PAST && b.from <= now + TL_FUTURE);
}

export const barTone = (i: Item) =>
  i.upcoming
    ? "border border-dashed border-sig-maint/70 bg-sig-maint/15"
    : i.kind === "maintenance"
      ? "bg-sig-maint/50"
      : i.state === "incident"
        ? "bg-sig-down"
        : "bg-sig-down/45";
// A long-running incident on a timeline: a thin red line through the middle, not a solid bar, so what else happened that
// week stays readable on top of it. The invisible ::before gives the pointer a taller strip to land on.
export const THIN = "top-1/2 h-[2px] -translate-y-1/2 bg-sig-down before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']";
// Long-running bars first, so later (shorter) bars are drawn over them and win the hover.
export const byLong = <T extends Bar>(bars: T[], now: number) => bars.toSorted((a, b) => Number(isLongRunning(b.i, now)) - Number(isLongRunning(a.i, now)));
export const barTitle = (name: string, i: Item) =>
  `${name}: ${i.title}\n${utcDay(i.start)} ${utcTime(i.start)}${i.end && i.end > i.start ? ` – ${utcTime(i.end)}` : ""}`;
export const barBox = (b: Bar, now: number) => ({ left: `${tlPct(b.from, now)}%`, width: `max(3px, ${tlPct(b.to, now) - tlPct(b.from, now)}%)` });

// A service's own week. Lives inside a tile (a button), so bars are spans: hover shows the card, a click falls through to the tile.
export function Lane({ source, items, now, className }: { source: Source; items: Item[]; now: number; className?: string }) {
  return (
    <div className={cn("relative h-[clamp(8px,4cqh,14px)] w-full", className)} role="img" aria-label="Last 7 days">
      <span className="absolute inset-x-0 top-1/2 h-px bg-tick" />
      {byLong(barsFor(items, now), now).map((b) => (
        <BarCard key={itemKey(b.i)} bar={b} source={source} now={now} className={isLongRunning(b.i, now) ? THIN : cn("inset-y-0", barTone(b.i))} />
      ))}
      <span className="absolute -inset-y-0.5 w-px bg-foreground/50" style={{ left: `${tlPct(now, now)}%` }} />
    </div>
  );
}

// One bar on the shared timeline. Hovering says what it is; clicking opens that service's history, and the card says so.
export function BarCard({ bar, source, now, onOpen, className }: { bar: Bar; source: Source; now: number; onOpen?: (s: Source) => void; className: string }) {
  const cls = cn("absolute rounded-[2px] outline-offset-2 transition-[filter] duration-150 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-ring", className);
  const i = bar.i;
  const maint = i.kind === "maintenance";
  const label = i.upcoming ? "Planned maintenance" : maint ? (i.state === "ok" ? "Maintenance, completed" : "Maintenance under way") : i.state === "incident" ? (isLongRunning(i, now) ? "Long-running incident" : "Open incident") : "Resolved incident";
  const from = i.upcoming ? i.date : i.start;
  const span = i.end ? i.end.getTime() - i.start.getTime() : 0;
  // Feeds with a single time per incident can't say how long it ran, so no length is claimed for them.
  const length = i.upcoming ? `starts in ${dur(from.getTime() - now)}` : span > 60_000 ? `lasted ${dur(span)}` : !i.end && i.steps.length ? `${dur(now - i.start.getTime())} so far` : "";
  return (
    <PreviewCard>
      <PreviewCardTrigger
        delay={80}
        closeDelay={60}
        render={
          onOpen ? (
            <button type="button" onClick={() => onOpen(source)} aria-label={barTitle(source.name, i)} className={cls} style={barBox(bar, now)} />
          ) : (
            <span className={cls} style={barBox(bar, now)} />
          )
        }
      />
      <PreviewCardPopup sideOffset={10} className="w-80 flex-col gap-2 p-3.5 text-left text-pretty">
        <div className="flex items-center gap-2 text-xs">
          <Logo source={source} small />
          <span className="font-medium">{source.name}</span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", maint ? "bg-sig-maint" : i.state === "incident" ? "bg-sig-down" : "bg-muted-foreground/50")} />
            {label}
          </span>
        </div>
        <p className="line-clamp-2 text-[13px] leading-snug font-medium">{i.title}</p>
        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {utcDay(from)} {utcTime(from)}
          {i.end && span > 60_000 && ` to ${utcTime(i.end)}`}
          {length && ` · ${length}`}
        </p>
        {i.update && <p className="line-clamp-3 text-xs leading-relaxed text-secondary-foreground">{i.update}</p>}
        <p className="border-t pt-2 text-[11px] text-muted-foreground">Click to see everything from {source.name}</p>
      </PreviewCardPopup>
    </PreviewCard>
  );
}

export type Span = { id: string; from: number; to: number };

// Stretches of time when two or more services had an incident at the same moment.
export function together(spans: Span[]) {
  const edges = spans.flatMap((sp) => [{ t: sp.from, id: sp.id, d: 1 }, { t: sp.to, id: sp.id, d: -1 }]).sort((a, b) => a.t - b.t || a.d - b.d);
  const live = new Map<string, number>();
  const out: { from: number; to: number; ids: Set<string> }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const e of edges) {
    live.set(e.id, (live.get(e.id) ?? 0) + e.d);
    if (!live.get(e.id)) live.delete(e.id);
    if (live.size > 1 && !cur) cur = { from: e.t, to: e.t, ids: new Set(live.keys()) };
    else if (cur && live.size > 1) live.forEach((_, id) => cur!.ids.add(id));
    else if (cur && live.size <= 1) {
      cur.to = e.t;
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

// Every service's incidents on one line. Bars are translucent, so overlapping outages read darker.
export function AllLane({ sources, results, now, onOpen }: { sources: Source[]; results: Record<string, Result>; now: number; onOpen: (s: Source) => void }) {
  const bars = byLong(
    sources.flatMap((s) =>
      barsFor(results[s.id]?.feed?.items ?? [], now)
        .filter((b) => b.i.kind === "incident" && !b.i.upcoming)
        .map((b) => ({ ...b, s })),
    ),
    now,
  );
  const maint = sources.flatMap((s) =>
    barsFor(results[s.id]?.feed?.items ?? [], now)
      .filter((b) => b.i.kind === "maintenance")
      .map((b) => ({ ...b, s })),
  );
  // A long-running incident overlaps everything else that week, so it is left out of "several at once".
  const bands = together(bars.filter((b) => !isLongRunning(b.i, now)).map((b) => ({ id: b.s.id, from: b.from, to: b.to }))).filter((b) => b.to >= now - TL_PAST);
  const days: number[] = [];
  for (let d = Math.ceil((now - TL_PAST) / DAY_MS) * DAY_MS; d < now + TL_FUTURE; d += DAY_MS) days.push(d);

  return (
    // Clipped sideways: the last day's label hangs past the edge and would make a phone scroll sideways.
    <div className="flex h-full min-h-20 flex-col overflow-x-clip px-5 pt-2.5 pb-3">
      <div className="flex items-baseline gap-4 pb-1.5 text-[11px] text-muted-foreground max-sm:flex-wrap max-sm:gap-y-1">
        <h2 className="text-xs text-secondary-foreground">Last 7 days and the next 2, all services</h2>
        <span className="ml-auto inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down/45" />Incident</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down" />Open</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-foreground/[0.08] ring-1 ring-sig-down/40" />Several at once</span>
        <span className="inline-flex items-center gap-1.5"><span className="relative h-2 w-3 before:absolute before:inset-x-0 before:top-[3px] before:h-[2px] before:rounded-full before:bg-sig-down" />Long-running</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1 w-3 rounded-[2px] bg-sig-maint/60" />Planned maintenance</span>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-y-0 right-0 bg-foreground/[0.03]" style={{ left: `${tlPct(now, now)}%` }} />
        {days.map((d) => (
          <div key={d} className="absolute inset-y-0 border-l border-border" style={{ left: `${tlPct(d, now)}%` }}>
            {Math.abs(tlPct(d, now) - tlPct(now, now)) > 4 && (
              <span className="absolute top-0 left-1.5 font-mono text-[10px] whitespace-nowrap text-muted-foreground">{utcDay(new Date(d))}</span>
            )}
          </div>
        ))}
        <div className="absolute inset-x-0 top-4 bottom-0">
          <span className="absolute inset-x-0 top-1/2 h-px bg-tick" />
          {bands.map((b) => (
            <Hint
              key={b.from}
              render={
                <div
                  className="absolute -inset-y-0.5 rounded-sm bg-foreground/[0.05] ring-1 ring-sig-down/40"
                  style={{ left: `${tlPct(b.from, now)}%`, width: `max(5px, ${tlPct(b.to, now) - tlPct(b.from, now)}%)` }}
                />
              }
            >
              <p className="text-[13px] font-medium">{b.ids.size} services had incidents at the same time</p>
              <p className="text-secondary-foreground">{sources.filter((x) => b.ids.has(x.id)).map((x) => x.name).join(", ")}</p>
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {utcDay(new Date(b.from))} {utcTime(new Date(b.from))} to {utcTime(new Date(b.to))}
              </p>
            </Hint>
          ))}
          {bars.map((b) => (
            <BarCard
              key={b.s.id + itemKey(b.i)}
              bar={b}
              source={b.s}
              now={now}
              onOpen={onOpen}
              className={isLongRunning(b.i, now) ? THIN : cn("top-[2px] bottom-[8px]", b.i.state === "incident" ? "bg-sig-down" : "bg-sig-down/40")}
            />
          ))}
          {maint.map((b) => (
            <BarCard
              key={b.s.id + itemKey(b.i)}
              bar={b}
              source={b.s}
              now={now}
              onOpen={onOpen}
              className={cn("bottom-0 h-[5px]", b.i.upcoming ? "bg-sig-maint/60" : b.i.state === "ok" ? "bg-sig-maint/25" : "bg-sig-maint")}
            />
          ))}
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-px bg-foreground/50" style={{ left: `${tlPct(now, now)}%` }}>
          <span className="absolute top-0 left-1.5 font-mono text-[10px] text-foreground">now</span>
        </div>
      </div>
    </div>
  );
}

// ---------- tiles ----------
// Text scales with the tile (container query units), so 4 services or 40 both fill the screen.

export const STAGES = ["Investigating", "Identified", "Monitoring", "Resolved"];
export const stageOf = (phase: string) => (/identif/i.test(phase) ? 1 : /monitor|verif/i.test(phase) ? 2 : /resolv/i.test(phase) ? 3 : 0);

// With seconds, how long an incident has run: `dur`'s units counted down to whole minutes, then the seconds on their
// own. The landing page's live wall ticks every second and turns this on (site/components/wall-window.tsx); the app's
// own wall keeps minutes.
export const Seconds = createContext(false);
const durSecs = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  if (h >= 48) return { main: dur(ms) };
  return { main: h ? `${h}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 60)}m`, secs: `${String(s % 60).padStart(2, "0")}s` };
};

// A React key for a feed item. Link and time alone repeat: Apple's feeds give every item the same link (its status
// page), so the title tells them apart.
export const itemKey = (i: { link: string; title: string; date: Date }) => `${i.link}|${i.title}|${i.date.getTime()}`;

export function dur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// Typical time to resolve for this service, from its own feed. Needs real start/end times.
export function typical(items: Item[]) {
  const d = items
    .filter((i) => i.kind === "incident" && i.end && i.end.getTime() - i.start.getTime() > 60_000)
    .map((i) => i.end!.getTime() - i.start.getTime())
    .sort((a, b) => a - b);
  return d.length >= 3 ? d[d.length >> 1] : undefined;
}

// What a service's own feed says about its recent record.
export function record(past: Item[], tick: number, known?: number) {
  const inc = past.filter((i) => i.kind === "incident");
  // ponytail: feeds hold their last ~25-60 events, so a busy feed covers fewer than 30 days; count over what it covers
  const oldest = past.length ? Math.min(...past.map((i) => i.date.getTime())) : tick;
  const days = Math.min(30, Math.max(1, Math.ceil((tick - oldest) / DAY_MS)));
  const last = inc.find((i) => i.state === "ok");
  const took = last?.end ? last.end.getTime() - last.start.getTime() : 0;
  return { last, took: took > 60_000 ? took : undefined, days, count: inc.filter((i) => tick - i.start.getTime() < days * DAY_MS).length, usual: known ?? typical(past) };
}

export const PART: Record<PartStatus, string> = {
  ok: "bg-sig-ok/55",
  degraded: "bg-sig-down",
  "partial outage": "bg-sig-down",
  outage: "bg-sig-down",
  maintenance: "bg-sig-maint",
};

// The vendor's own parts (API, dashboard, regions…), troubled ones first, as many as the tile has room for.
export function Parts({ health, rows, cols }: { health: Health; rows: number; cols: number }) {
  const max = rows * cols;
  if (max < 3) return null; // one name and "+6 more" says nothing
  const sorted = [...health.bad, ...health.parts.filter((p) => p.status === "ok")];
  const shown = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  return (
    <ul className="grid gap-x-4 text-xs leading-5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {shown.map((p, i) => (
        <Hint
          key={i} // a page can list two parts under one name
          render={
            <li className="flex min-w-0 items-center gap-1.5">
              <span className={cn("size-1.5 shrink-0 rounded-full", PART[p.status])} />
              <span className={cn("truncate", p.status === "ok" ? "text-muted-foreground" : "text-foreground")}>{p.name}</span>
              {!!p.hit && <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{p.hit}/{p.of}</span>}
            </li>
          }
        >
          <p className="text-[13px] font-medium">{p.name}</p>
          <p className="flex items-center gap-1.5 text-secondary-foreground">
            <span className={cn("size-1.5 shrink-0 rounded-full", PART[p.status])} />
            {p.status === "ok" ? "Normal" : p.status[0].toUpperCase() + p.status.slice(1)}
            {!!p.of && ` · ${p.hit} of ${p.of} affected`}
          </p>
        </Hint>
      ))}
      {sorted.length > shown.length && <li className="text-muted-foreground">+{sorted.length - shown.length} more</li>}
    </ul>
  );
}

// Pages with no component summary fill the same space with what the feed does have: earlier events.
export function Earlier({ items }: { items: Item[] }) {
  return (
    <ol className="text-xs leading-5">
      {items.map((i) => (
        <li key={itemKey(i)} className="flex min-w-0 gap-3">
          <span className="w-12 shrink-0 font-mono text-muted-foreground tabular-nums">{utcDay(i.date)}</span>
          <span className="truncate text-muted-foreground">{i.title}</span>
        </li>
      ))}
    </ol>
  );
}

// How a card says "incident": red at the top that fades out by the middle, so the timeline at the bottom sits on the
// page's own colour and reads the same as on a calm card. Drawn over the tile's solid background, never in place of it:
// tiles sit on a lighter ground that draws the dividing lines, and a see-through tile lets that grey show.
export const HOT = "bg-linear-to-b from-sig-down/[0.14] to-transparent to-55% hover:from-sig-down/[0.18]";
// Maintenance under way: the same idea in blue, fainter and shorter, with no top line, so it never competes with an incident.
export const COOL = "bg-linear-to-b from-sig-maint/[0.10] to-transparent to-45% hover:from-sig-maint/[0.14]";

// A tile's share of the wall on a desktop: one column wide and one row tall, less the 1px seams. It may grow, never shrink.
export const IN_GRID = "lg:h-[calc((100%-(var(--rows)-1)*1px)/var(--rows))] lg:shrink-0 lg:basis-[calc((100%-(var(--cols)-1)*1px)/var(--cols)-1px)]";

export const TILE =
  "group relative flex max-lg:min-h-56 min-w-0 flex-1 basis-0 flex-col overflow-hidden bg-background text-left @container tile transition-colors duration-150 hover:bg-card focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function Tile({ source, result, tick, box, index, movable, onOpen }: { source: Source; result?: Result; tick: number; box: Box; index: number; movable: boolean; onOpen: () => void }) {
  // Rearranging takes two steps on purpose: hover a tile, then drag it by the tab that appears. The rest of the tile only
  // ever opens it, so nobody moves a card by accident.
  const { ref, handleRef, isDragging } = useSortable({ id: source.id, index, disabled: !movable });
  if (!result?.feed && !result?.error) {
    return (
      <div ref={movable ? ref : undefined} className={cn("flex max-lg:min-h-36 min-w-0 flex-1 basis-0 flex-col justify-between gap-4 bg-background p-[clamp(12px,5cqmin,28px)] @container", IN_GRID)}>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-[clamp(16px,20cqh,48px)] w-1/2" />
      </div>
    );
  }

  const feed = result.feed;
  const health = result.health;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const shown = feed ? wallState(past, tick) : undefined;
  // A long-running incident reads as red accents on a calm card; the dot stays red but does not pulse.
  const state = shown === "long" ? "incident" : shown;
  const { fresh, long: longOpen } = openIncidents(past, tick);
  const active = fresh[0];
  const long = active ? undefined : longOpen[0];
  const maintNow = past.filter((i) => i.state === "maintenance");
  const rec = record(past, tick, result?.health?.resolve?.usual);
  const closed = justResolved(past, tick);
  const took = closed ? closed.took : rec.took;
  const planned = feed?.items
    .filter((i) => i.upcoming && i.date.getTime() > tick)
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];

  // Decide what fits. These mirror the CSS sizes below closely enough to count whole rows.
  const min = Math.min(box.w, box.h);
  const pad = Math.min(28, Math.max(12, min * 0.05));
  const showLane = box.h >= 120;
  // One maintenance line at most: work under way now, otherwise the next planned window.
  const noteH = maintNow.length || planned ? 24 : 0;
  const showFacts = box.h >= 165 + noteH && !active && !long;
  const used = pad * 2 + Math.min(34, Math.max(15, box.w * 0.065)) * 1.3 + Math.min(72, Math.max(26, min * 0.14)) + (showFacts ? 50 : 0) + noteH + (showLane ? 28 : 0) + (active || closed ? 40 : 0) + (long ? 76 : 0);
  const rows = Math.min(7, Math.floor((box.h - used - 20) / 20));
  const cols = Math.max(1, Math.floor((box.w - pad * 2) / 150));

  return (
    <button
      ref={movable ? ref : undefined}
      type="button"
      onClick={onOpen}
      className={cn(TILE, IN_GRID, shown === "incident" && HOT, shown === "maintenance" && COOL, isDragging && "z-20 shadow-2xl ring-1 ring-border")}
    >
      {shown === "incident" && <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />}
      {movable && (
        // A span, not a button: it sits inside the tile, which is one. Keyboards use Move earlier and Move later in the detail view.
        <span
          ref={handleRef}
          aria-hidden
          tabIndex={-1} // or the drag library makes this hidden tab a keyboard stop
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "absolute top-0 left-1/2 z-10 flex h-4 w-10 -translate-x-1/2 cursor-grab items-center justify-center rounded-b-md border border-t-0 bg-card text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:text-foreground [@media(hover:none)]:opacity-70",
            isDragging && "cursor-grabbing opacity-100",
          )}
        >
          <GripHorizontalIcon className="size-3.5" strokeWidth={1.5} />
        </span>
      )}
      <div className="flex w-full flex-1 flex-col p-[clamp(12px,5cqmin,28px)] max-lg:shrink-0 lg:min-h-0">
        <div className="flex items-center gap-[clamp(6px,2cqw,12px)]">
          {state ? (
            <Signal state={state} live={shown === "incident" || shown === "maintenance"} className="size-[clamp(8px,2.4cqw,14px)]" />
          ) : (
            <span className="size-2 rounded-full bg-muted-foreground/40" />
          )}
          <span className="truncate text-[clamp(15px,min(6.5cqw,27cqh),34px)] font-medium leading-tight tracking-tight">{source.name}</span>
          {result.error ? (
            <span className="ml-auto shrink-0 font-mono text-[clamp(10px,2.8cqw,13px)] text-muted-foreground">No feed</span>
          ) : (
            health &&
            box.w >= 250 && (
              <span className={cn("ml-auto shrink-0 pl-2 text-[clamp(10px,2.8cqw,13px)]", health.affected && state === "incident" ? "text-foreground" : "text-muted-foreground")}>
                {health.affected
                  ? `${health.affected} of ${health.total} ${result.pinned ? "pinned " : ""}parts affected`
                  : health.maint
                    ? `${health.maint} of ${health.total} ${result.pinned ? "pinned parts " : ""}in maintenance`
                    : `${health.total} ${result.pinned ? "pinned " : ""}${health.total === 1 ? "part" : "parts"} normal`}
              </span>
            )
          )}
        </div>

        {rows > 0 && (
          <div className="pt-3">
            {health ? <Parts health={health} rows={rows} cols={cols} /> : <Earlier items={past.filter((i) => i !== rec.last && i !== active && i !== long).slice(0, rows)} />}
          </div>
        )}

        <div className="mt-auto pt-[clamp(8px,4cqh,20px)] lg:min-h-0">
          {result.error ? (
            <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">Couldn’t read this feed</p>
          ) : active ? (
            <div className="flex flex-col gap-[clamp(6px,3cqh,14px)]">
              <p className="tile-title line-clamp-2 text-[clamp(13px,4cqw,18px)] leading-snug font-medium">{active.title}</p>
              <Clock item={active} tick={tick} usual={active.kind === "incident" ? rec.usual : undefined} />
              {active.kind !== "maintenance" && <Stages item={active} />}
            </div>
          ) : long ? (
            <LongRunning item={long} tick={tick} />
          ) : closed ? (
            <div className="flex flex-col gap-[clamp(6px,3cqh,14px)]">
              <p className="flex items-baseline gap-[0.35em] leading-none">
                <span className="text-[clamp(12px,3.4cqw,17px)] text-muted-foreground">Resolved</span>
                <span className="text-[clamp(26px,14cqmin,72px)] font-medium tracking-tight tabular-nums">{closed.ago < 60_000 ? "just now" : dur(closed.ago)}</span>
                {closed.ago >= 60_000 && <span className="text-[clamp(12px,3.4cqw,17px)] text-muted-foreground">ago</span>}
              </p>
              <Stages item={closed.item} />
            </div>
          ) : (
            <Quiet since={rec.last ? (rec.last.end ?? rec.last.date).getTime() : undefined} tick={tick} />
          )}

          {result.partial && !result.loading && <p className="tile-since mt-[clamp(6px,2.5cqh,12px)] text-[clamp(11px,2.8cqw,13px)] text-muted-foreground">Live state only. Its history could not be read from here</p>}
          {showFacts && rec.last && !result.partial && (
            <dl className="mt-[clamp(8px,3cqh,14px)] space-y-0.5 text-[clamp(11px,2.9cqw,13px)] leading-snug">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="truncate text-secondary-foreground">{rec.last.title}</dt>
                {took && <dd className="shrink-0 font-mono text-muted-foreground tabular-nums">took {dur(took)}</dd>}
              </div>
              <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
                <dt className="truncate">
                  {rec.count} {rec.count === 1 ? "incident" : "incidents"} in {rec.days} days
                </dt>
                {rec.usual && <dd className="shrink-0 font-mono tabular-nums">usually {dur(rec.usual)}</dd>}
              </div>
            </dl>
          )}
          {maintNow[0] && (
            <p className="tile-since mt-[clamp(6px,2.5cqh,12px)] flex min-w-0 items-center gap-2 text-[clamp(11px,2.8cqw,13px)] text-muted-foreground">
              <span className="size-1.5 shrink-0 rounded-full bg-sig-maint" />
              <span className="truncate">
                Planned maintenance under way: {maintNow[0].title}
                {maintNow.length > 1 && ` and ${maintNow.length - 1} more`}
              </span>
              <span className="ml-auto shrink-0 font-mono tabular-nums">{dur(tick - maintNow[0].start.getTime())}</span>
            </p>
          )}
          {planned && !maintNow.length && !result.error && (
            <p className="tile-since mt-[clamp(6px,2.5cqh,12px)] flex items-center gap-2 text-[clamp(11px,2.8cqw,13px)] text-muted-foreground">
              <span className="size-1.5 rounded-full bg-sig-maint" />
              Maintenance in {dur(planned.date.getTime() - tick)}
            </p>
          )}
          {showLane && feed && !(result.partial && !result.loading) && <Lane source={source} items={feed.items} now={tick} className="mt-[clamp(8px,3.5cqh,16px)]" />}
        </div>
      </div>
    </button>
  );
}

// A quiet service on a crowded wall: one line, still one click from the detail.
export function Chip({ source, result, tick, onOpen }: { source: Source; result?: Result; tick: number; onOpen: () => void }) {
  const feed = result?.feed;
  const state = feed ? currentState(feed) : undefined;
  const long = feed && wallState(feed.items, tick) === "long" ? openIncidents(feed.items, tick).long[0] : undefined;
  const last = feed?.items.find((i) => !i.upcoming && i.kind === "incident" && i.state === "ok");
  const q = last ? tick - (last.end ?? last.date).getTime() : undefined;
  const qf = q === undefined ? undefined : quietFor(q);
  const closed = feed && justResolved(feed.items, tick);
  const note = result?.error
    ? "no feed"
    : long
      ? `${Math.floor((tick - long.start.getTime()) / DAY_MS)}d open`
      : state === "maintenance"
      ? "maintenance"
      : closed
        ? closed.ago < 60_000 ? "just now" : `${dur(closed.ago)} ago` // in green: "resolved 12m" left no room for the name
        : qf
          ? `${qf[0]}${qf[1][0]}` // 12m, 5h, 3d
          : "";
  return (
    <Hint
      render={
        <button
          type="button"
          onClick={onOpen}
          className="flex h-9 min-w-0 items-center gap-2 border-r border-b bg-background px-3 text-left text-[13px] transition-colors duration-150 hover:bg-card focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
          {state ? <Signal state={state} /> : <span className="size-2 shrink-0 rounded-full bg-muted-foreground/40" />}
          <Logo source={source} small />
          <span className="truncate">{source.name}</span>
          <span className={cn("ml-auto shrink-0 font-mono text-[11px] tabular-nums", state === "maintenance" ? "text-sig-maint" : closed ? "text-sig-ok" : "text-muted-foreground")}>{note}</span>
        </button>
      }
    >
      <p className="flex items-center gap-2 text-[13px] font-medium">
        <Logo source={source} small />
        {source.name}
      </p>
      <p className="text-secondary-foreground">
        {result?.error ? "The feed could not be read" : state === "maintenance" ? "Planned maintenance under way" : long ? `Long-running incident, open ${Math.floor((tick - long.start.getTime()) / DAY_MS)} days` : state === "incident" ? "Open incident" : closed ? `Resolved ${closed.ago < 60_000 ? "just now" : `${dur(closed.ago)} ago`}${closed.took ? `, took ${dur(closed.took)}` : ""}` : q !== undefined ? `Quiet for ${dur(q)}` : state ? "No incidents on record" : "Loading"}
      </p>
      {last && <p className="line-clamp-2 text-muted-foreground">Last incident: {last.title}</p>}
    </Hint>
  );
}

// Text that fills the height it is given and stops on a whole line, with an ellipsis. With no room for even one line it shows nothing.
export function FitLines({ children, className }: { children: string; className?: string }) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [lines, setLines] = useState<number>();
  useLayoutEffect(() => {
    if (!el) return;
    const fit = () => {
      const lh = parseFloat(getComputedStyle(el.firstElementChild!).lineHeight);
      if (lh > 0) setLines(Math.floor((el.clientHeight + 1) / lh));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
      <p className={className} style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines || 1, overflow: "hidden", visibility: lines === 0 ? "hidden" : undefined }}>
        {children}
      </p>
    </div>
  );
}

// An open incident gets the room: what the vendor last said, which parts are hit, how long it has run.
export function IncidentCard({ source, result, tick, onOpen, named }: { source: Source; result?: Result; tick: number; onOpen: () => void; named?: Named }) {
  const past = result?.feed?.items.filter((i) => !i.upcoming) ?? [];
  // The fresh incident leads; a long-running one beside it is listed under "Also open".
  const { fresh, long } = openIncidents(past, tick);
  const openNow = [...fresh, ...long];
  const item = openNow[0];
  if (!item) return null;
  const bad = result?.health?.bad ?? [];

  return (
    // At its own compact height, at least 320px wide; a row of cards wraps rather than squeezing or stretching.
    <button type="button" onClick={onOpen} className={cn(TILE, HOT, "max-lg:flex-none lg:min-h-60 lg:basis-80")}>
      <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />
      <div className="flex w-full flex-1 flex-col gap-[clamp(8px,3cqh,16px)] p-[clamp(14px,4cqmin,28px)] max-lg:shrink-0 lg:min-h-0">
        <div className="flex items-center gap-[clamp(8px,1.5cqw,12px)]">
          <Signal state="incident" live className="size-[clamp(9px,1.6cqw,14px)]" />
          <span className="truncate text-[clamp(18px,4.2cqw,34px)] font-medium leading-tight tracking-tight">{source.name}</span>
          {/* The count is always here, because a short card has no room to list the others. */}
          {(named || openNow.length > 1) && (
            <span className="ml-auto flex shrink-0 items-center gap-3">
              {openNow.length > 1 && <span className="text-[clamp(11px,2.8cqw,13px)] text-foreground">{openNow.length} open</span>}
              {named && <NamedBy named={named} />}
            </span>
          )}
        </div>

        {/* One column in a narrow card; in a wide one the words sit left and the numbers right. */}
        <div className="flex flex-col gap-[clamp(8px,3cqh,16px)] lg:min-h-0 lg:flex-1 @4xl:flex-row @4xl:gap-12">
          {/* Never shorter than its title: in a short card the list of parts gives up its rows first. */}
          <div className="flex flex-col gap-[clamp(6px,2.5cqh,12px)] lg:flex-1">
            <p className="tile-title line-clamp-2 shrink-0 text-[clamp(15px,2.9cqw,22px)] leading-snug font-medium">{item.title}</p>
            {/* The vendor's latest words. Takes whatever room is left and ends on a whole line. */}
            <div className="tile-update flex flex-col overflow-hidden max-lg:max-h-40 lg:min-h-0 lg:flex-[1_1_0px]">
              <FitLines className="max-w-[75ch] text-[clamp(13px,2cqw,15px)] leading-relaxed text-secondary-foreground">{item.update}</FitLines>
              {openNow.length > 1 && <span className="shrink-[9999] basis-3" />}
              {openNow.length > 1 && (
                // Whole rows only: a row that does not fit wraps into a second column, which is out of sight. The empty
                // `before` lets the first row wrap too.
                <ul className="flex min-h-0 flex-col flex-wrap gap-y-1 overflow-hidden text-[13px] before:h-0 before:w-full before:content-['']">
                  {openNow.slice(1).map((o) => (
                    <li key={itemKey(o)} className="flex w-full min-w-0 items-baseline gap-2">
                      <span className="shrink-0 text-sig-down">Also open</span>
                      <span className="truncate">{o.title}</span>
                      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{dur(tick - o.start.getTime())}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-end gap-[clamp(8px,3cqh,16px)] max-lg:shrink-0 lg:min-h-0 @4xl:w-[36%] @4xl:shrink-0">
            {bad.length > 0 && (
              // Rows are 20px. When the card squeezes this list, the clip hides what is left of a row that no longer fits.
              <ul className="tile-since flex max-h-10 min-h-0 flex-wrap gap-x-4 overflow-hidden text-xs leading-5 [clip-path:inset(0_0_mod(100%+0.5px,20px)_0)]">
                {bad.map((p, i) => (
                  <li key={i} className="flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", PART[p.status])} />
                    {p.name} <span className="text-muted-foreground">{p.status}</span>
                  </li>
                ))}
              </ul>
            )}
            <Clock item={item} tick={tick} usual={result?.health?.resolve?.usual ?? typical(past)} />
            <Stages item={item} />
          </div>
        </div>
        <Lane source={source} items={result?.feed?.items ?? []} now={tick} className="tile-since" />
      </div>
    </button>
  );
}

export function Clock({ item, tick, usual }: { item: Item; tick: number; usual?: number }) {
  const maint = item.kind === "maintenance";
  const exact = item.steps.length > 0; // single-stamp feeds only know the latest update time
  const ran = useContext(Seconds) ? durSecs(tick - item.start.getTime()) : { main: dur(tick - item.start.getTime()), secs: undefined };
  return (
    <div className="flex shrink-0 items-end gap-3">
      <span className={cn("font-mono text-[clamp(22px,11cqmin,56px)] leading-none font-medium tabular-nums", maint ? "text-sig-maint" : "text-sig-down")}>
        {ran.main}
        {ran.secs && <span className="ml-[0.3em] text-[0.5em] opacity-70">{ran.secs}</span>}
        {!exact && "+"}
      </span>
      <span className="tile-since pb-[0.2em] text-[clamp(11px,2.6cqw,13px)] leading-tight text-muted-foreground">
        {maint ? "in progress" : exact ? "and counting" : "since last update"}
        {usual && (
          <>
            <br />
            usually {dur(usual)}
          </>
        )}
      </span>
    </div>
  );
}

// Open incidents light up in red. A resolved one (shown for a while after it closes) ends on Resolved, in green.
export function Stages({ item }: { item: Item }) {
  const done = item.state === "ok";
  const stage = done ? 3 : Math.max(stageOf(item.phase), ...item.steps.map((s) => stageOf(s.phase)));
  // When each stage was first reached, from the stamped updates.
  const reached = STAGES.map((_, k) => (k === 0 ? item.start : item.steps.find((s) => stageOf(s.phase) === k)?.at));
  const exact = item.steps.length > 0;
  return (
    <ol className="tile-update grid shrink-0 grid-cols-4 gap-1">
      {STAGES.map((name, k) => (
        <li key={name} className="min-w-0">
          <span className={cn("block h-[clamp(3px,1cqh,5px)] rounded-full", k < stage ? (done ? "bg-sig-ok/50" : "bg-sig-down/50") : k === stage ? (done ? "bg-sig-ok" : "bg-sig-down") : "bg-tick")} />
          <span className={cn("mt-1 block truncate text-[clamp(9px,2.3cqw,12px)]", k === stage ? "text-foreground" : "text-muted-foreground")}>{name}</span>
          {exact && reached[k] && k <= stage && (
            <span className="block font-mono text-[clamp(9px,2.1cqw,11px)] text-muted-foreground tabular-nums">{utcTime(reached[k]!).replace(" UTC", "")}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

// A calm card with red accents: the vendor has left this incident open for days. Says how long, what the vendor last
// said and when, without the big red card or the running timer.
export function LongRunning({ item, tick }: { item: Item; tick: number }) {
  const age = tick - item.start.getTime();
  const days = Math.floor(age / DAY_MS);
  const [n, unit] = quietFor(age);
  const said = item.steps.at(-1)?.at ?? item.date;
  return (
    <div className="flex flex-col gap-[clamp(4px,1.6cqh,8px)]">
      <Badge variant="outline" className="self-start border-sig-down/60 bg-transparent text-sig-down dark:bg-transparent">
        <ClockIcon strokeWidth={1.75} />
        Long-running, open {days} days
      </Badge>
      <p className="tile-title line-clamp-2 text-[clamp(13px,4cqw,18px)] leading-snug font-medium">{item.title}</p>
      {item.update && (
        <p className="tile-since truncate text-[clamp(11px,2.8cqw,13px)] text-muted-foreground">
          <span className="font-mono tabular-nums">{utcDay(said)}</span> · {item.update}
        </p>
      )}
      <p className="flex items-baseline gap-[0.35em] pt-[clamp(2px,1cqh,6px)] leading-none">
        <span className="text-[clamp(22px,10cqmin,48px)] font-medium tracking-tight text-sig-down tabular-nums">{n}</span>
        <span className="truncate text-[clamp(12px,3.4cqw,17px)] text-muted-foreground">
          {unit} open{item.phase && `, vendor says ${item.phase.toLowerCase()}`}
        </span>
      </p>
    </div>
  );
}

export function Quiet({ since, tick }: { since?: number; tick: number }) {
  const [n, unit] = since === undefined ? [] : quietFor(tick - since);
  return n !== undefined ? (
    <p className="flex items-baseline gap-[0.35em] leading-none">
      <span className="text-[clamp(26px,14cqmin,72px)] font-medium tracking-tight tabular-nums">{n}</span>
      <span className="text-[clamp(12px,3.4cqw,17px)] text-muted-foreground">{unit} quiet</span>
    </p>
  ) : (
    <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">No incidents in this feed</p>
  );
}


// Vendor mark from the feed service, on a light chip so dark marks stay visible (an all-white mark was redrawn dark
// when it was collected). Falls back to the initial, which is also all a pasted custom feed ever gets (see logoUrl).
// `sheet`: for a list of the whole catalogue. The mark is cut from one picture of them all, so the list makes one
// request and not hundreds, which Cloudflare refuses (scripts/logo-sheet.mjs). A vendor not in it yet is asked for alone.
const SHEET_AT = new Map(SHEET.ids.map((id, i) => [id, i]));
export function Logo({ source, small, large, sheet }: { source: Source; small?: boolean; large?: boolean; sheet?: boolean }) {
  const [bad, setBad] = useState(false);
  const src = logoUrl(source);
  const at = sheet ? SHEET_AT.get(source.id) : undefined;
  const px = small ? 12 : large ? 32 : 20;
  const size = small ? "size-3" : large ? "size-8" : "size-5";
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden bg-white font-medium text-neutral-700", small ? "size-[18px] rounded text-[10px]" : large ? "size-14 rounded-xl text-xl" : "size-8 rounded-lg text-sm")}>
      {bad || !src ? (
        source.name.slice(0, 1).toUpperCase()
      ) : at !== undefined ? (
        <span className="relative overflow-hidden" style={{ width: px, height: px }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoSheet.src} alt="" loading="lazy" width={SHEET.cols * px} height={SHEET.rows * px} className="absolute max-w-none" style={{ left: -(at % SHEET.cols) * px, top: -Math.floor(at / SHEET.cols) * px }} ref={(img) => { if (failedEarly(img)) setBad(true); }} onError={() => setBad(true)} />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" width={px} height={px} className={size} ref={(img) => { if (failedEarly(img)) setBad(true); }} onError={() => setBad(true)} />
      )}
    </span>
  );
}

