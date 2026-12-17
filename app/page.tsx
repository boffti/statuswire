"use client";

import { ArrowUpRightIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, EllipsisIcon, GripHorizontalIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuShortcut, MenuTrigger } from "@/components/ui/menu";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "@/components/ui/preview-card";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { DEFAULT_IDS, POPULAR, type Source } from "@/lib/feeds";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type Health, loadHealth, offPin, type PartStatus, pinHealth, pinKey } from "@/lib/health";
import { feedReader } from "@/lib/adapters";
import { currentState, type Feed, type Item, loadFeed, type State } from "@/lib/parse";
import { loadHistory, loadSeeds } from "@/lib/live";
import { cn } from "@/lib/utils";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { incidentChanges, inOrder, missed, moved, tilesThatFit, verdict, inSlots, fullFirst } from "@/lib/wall";

const STORE_KEY = "statuswire:v1";
const RAIL_KEY = "statuswire:rail";
const WAVE_MS = 900; // how long the theme wave takes to cross the page
const THEME_KEY = "statuswire:theme"; // "light" or "dark"; absent means follow the system. Read before first paint in layout.tsx
const NOTIFY_KEY = "statuswire:notify";
const SEEN_KEY = "statuswire:seen"; // when this browser last had the wall in view
const AWAY_MS = 30 * 60_000; // gone for longer than this and the rail says what changed meanwhile
const REFRESH_MS = 2 * 60 * 1000;
const DAYS = 30;
const DAY_MS = 86_400_000;

// `pins`: per service, the parts this person depends on. The wall ignores the rest of that service.
// `order`: the person's own arrangement of the wall, as service ids. Absent until they move something.
type Saved = { ids: string[]; custom: Source[]; pins?: Record<string, string[]>; order?: string[] };
// `partial`: the feed holds only what the hosted reader publishes (what is open, what is planned, the last incident), not the history.
type Result = { feed?: Feed; health?: Health | null; error?: string; loading: boolean; pinned?: boolean; partial?: boolean };

// ---------- formatting ----------

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(d: Date, now: number) {
  const s = (d.getTime() - now) / 1000;
  for (const [unit, n] of [["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]] as const) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  }
  return "just now";
}
const utcTime = (d: Date) => `${d.toISOString().slice(11, 16)} UTC`;
const utcDay = (d: Date) => d.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

// ---------- signal light: the one animated thing, only when something is live ----------

const SIG: Record<State, string> = { ok: "bg-sig-ok", incident: "bg-sig-down", maintenance: "bg-sig-maint" };
const LABEL: Record<State, string> = { ok: "Operational", incident: "Incident", maintenance: "Maintenance" };

function Signal({ state, live, className }: { state: State; live?: boolean; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-2 shrink-0 rounded-full", SIG[state], className)}>
      {live && state === "incident" && (
        <span className={cn("absolute inset-0 rounded-full [animation:signal_1.6s_var(--ease-out-soft)_infinite]", SIG[state])} />
      )}
    </span>
  );
}

// ---------- fit N tiles into the available box without scrolling ----------

type Box = { w: number; h: number };

function useBox() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<Box>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size] as const;
}

const isWall = () => typeof window !== "undefined" && window.innerWidth >= 1024;

function useFitGrid(count: number) {
  const [ref, size] = useBox();
  // Pick the column count whose tiles stay closest to a 16:10 shape while being as large as possible.
  let best = { cols: 1, rows: Math.max(count, 1), score: -1 };
  for (let cols = 1; cols <= Math.max(count, 1); cols++) {
    const rows = Math.ceil(count / cols);
    const score = Math.min(size.w / cols / 1.6, size.h / rows); // usable height of a 16:10 tile
    if (score > best.score) best = { cols, rows, score };
  }
  // Tiles decide what to show from their size. Below the desktop breakpoint the page scrolls and tiles have a set height.
  const box: Box = isWall() ? { w: size.w / best.cols, h: size.h / best.rows } : { w: size.w >= 640 ? size.w / 2 : size.w, h: 250 };
  return { ref, cols: best.cols, rows: best.rows, box };
}

// ---------- side rail: scrollable, but returns to the newest entries after a pause ----------

const RAIL_RETURN_MS = 30_000;

function useAutoTop(delay: number, contentKey: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hovering = useRef(false);
  const [more, setMore] = useState(false); // is there content below the fold? drives the bottom fade

  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, []);

  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    const el = ref.current;
    if (!el || el.scrollTop === 0 || hovering.current) return;
    timer.current = setTimeout(() => el.scrollTo({ top: 0, behavior: "smooth" }), delay);
  }, [delay]);

  useEffect(() => measure(), [measure, contentKey]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    ref,
    more,
    onScroll: () => {
      measure();
      schedule();
    },
    // Don't yank the list away while someone is reading it.
    hold: () => {
      hovering.current = true;
      clearTimeout(timer.current);
    },
    release: () => {
      hovering.current = false;
      schedule();
    },
  };
}

// ---------- page ----------

export default function Home() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [raw, setResults] = useState<Record<string, Result>>({});
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [clock, setClock] = useState<Date | null>(null);
  const [selected, setSelected] = useState<Source | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [theme, setThemeState] = useState("system");
  useEffect(() => setThemeState(localStorage.getItem(THEME_KEY) ?? "system"), []);
  // Where the last press landed, so the new theme can spread out from it.
  const press = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const on = (e: PointerEvent) => (press.current = { x: e.clientX, y: e.clientY });
    const off = () => (press.current = null); // a key was used since: that press is no longer where the choice was made
    document.addEventListener("pointerdown", on, true);
    document.addEventListener("keydown", off, true);
    return () => (document.removeEventListener("pointerdown", on, true), document.removeEventListener("keydown", off, true));
  }, []);
  const wave = useRef<ViewTransition | null>(null);
  const setTheme = (t: string) => {
    const apply = () => {
      if (t === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, t);
      setThemeState(t);
      (window as unknown as { __theme?: () => void }).__theme?.();
    };
    const root = document.documentElement;
    const was = root.classList.contains("dark");
    const will = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    // Nothing to sweep if the colours stay the same, the browser cannot do it, or the person asked for less motion.
    if (was === will || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    // Chosen with the keyboard: start from the focused item instead of an old pointer position.
    const box = document.activeElement?.getBoundingClientRect();
    const at = press.current ?? (box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: innerWidth, y: 0 });
    press.current = null;
    const reach = Math.hypot(Math.max(at.x, innerWidth - at.x), Math.max(at.y, innerHeight - at.y));
    // A hard edge sweeping between a dark and a light page is tiring to watch. The new page is shown through a round
    // mask with a wide, soft rim (see .theme-wave in globals.css) that grows from the press; the sweep is unhurried,
    // easing in and out, because a fast one is tiring too. The mask's solid part is the inner 60% of its radius, so it is sized to cover the far corner.
    const size = (2 * reach) / 0.6;
    root.classList.add("theme-wave");
    const move = (wave.current = document.startViewTransition(apply));
    // A second change before this one ends skips it; then there is nothing to animate.
    void move.ready.then(() =>
      root.animate(
        [
          { maskSize: "0px 0px", maskPosition: `${at.x}px ${at.y}px` },
          { maskSize: `${size}px ${size}px`, maskPosition: `${at.x - size / 2}px ${at.y - size / 2}px` },
        ],
        // fill: the mask must stay fully open until the transition is torn down. Without it the mask snaps back to nothing
        // for a frame at the end and the old theme flashes through.
        { duration: WAVE_MS, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "both", pseudoElement: "::view-transition-new(root)" },
      ),
    ).catch(() => {});
    void move.finished.finally(() => wave.current === move && root.classList.remove("theme-wave"));
  };
  useEffect(() => setRailOpen(localStorage.getItem(RAIL_KEY) !== "closed"), []);
  // "Since you last looked": while the wall is in view it stamps the time once a minute. Coming back after a
  // long gap, the last stamp is where the catching up starts.
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== "visible") return;
      const last = Number(localStorage.getItem(SEEN_KEY));
      if (last && Date.now() - last > AWAY_MS) setSince(last);
      localStorage.setItem(SEEN_KEY, String(Date.now()));
    };
    look();
    const t = setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  const [allRecent, setAllRecent] = useState(false);
  const [notify, setNotify] = useState(false);
  useEffect(() => setNotify(localStorage.getItem(NOTIFY_KEY) === "on" && "Notification" in window && Notification.permission === "granted"), []);
  const toggleNotify = async () => {
    if (notify) {
      localStorage.removeItem(NOTIFY_KEY);
      return setNotify(false);
    }
    if (!("Notification" in window)) return void toastManager.add({ title: "This browser has no notifications", type: "error" });
    const allowed = Notification.permission === "granted" || (await Notification.requestPermission()) === "granted";
    if (!allowed) {
      return void toastManager.add({ title: "Notifications are blocked for this site", description: "Allow them in the browser's site settings, then try again", type: "error" });
    }
    localStorage.setItem(NOTIFY_KEY, "on");
    setNotify(true);
    new Notification("statuswire", { body: "You will hear about new and resolved incidents while this tab is open" });
  };
  const toggleRail = () =>
    setRailOpen((o) => {
      localStorage.setItem(RAIL_KEY, o ? "closed" : "open");
      return !o;
    });

  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());

  // The list lives in this browser only.
  useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem(STORE_KEY) ?? "") as Saved);
    } catch {
      setSaved({ ids: DEFAULT_IDS, custom: [] });
    }
  }, []);
  useEffect(() => {
    if (saved) localStorage.setItem(STORE_KEY, JSON.stringify(saved));
  }, [saved]);

  // Wall clock, for people glancing at a dedicated screen.
  useEffect(() => {
    setClock(new Date());
    const t = setInterval(() => setClock(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const sources = useMemo<Source[]>(
    () => (saved ? inOrder([...POPULAR.filter((p) => saved.ids.includes(p.id)), ...saved.custom], saved.order) : []),
    [saved],
  );

  const refresh = useCallback(async (list: Source[]) => {
    setResults((r) => Object.fromEntries(list.map((s) => [s.id, { ...r[s.id], loading: true }])));
    // One request paints every service that has nothing to show yet; each service's own page then replaces it.
    const live = loadSeeds();
    live.then((m) => setResults((r) => ({ ...r, ...Object.fromEntries(list.filter((s) => m[s.id] && r[s.id]?.loading && !r[s.id].feed).map((s) => [s.id, { feed: m[s.id], partial: true, loading: true }])) })));
    await Promise.all(
      list.map(async (s) => {
        // The feed says what happened; the component summary (where a page publishes one) says which parts are affected now.
        const health = loadHealth(s.url, s.health ? s.page : undefined);
        let asked: ReturnType<typeof loadHistory> | undefined;
        const theirs = () => (asked ??= live.then((m) => loadHistory(s.id, m[s.id])));
        try {
          // A page the catalogue knows refuses browsers is read from the hosted reader when there is one; the relay is for the rest.
          const feed = (s.relay && (await theirs())) || (await loadFeed(s.url, s.relay, feedReader(s.via, s.page)));
          const got = await health;
          setResults((r) => ({ ...r, [s.id]: { feed, health: got, loading: false } }));
        } catch (e) {
          // This browser could not read the page. If the hosted reader just did, show its 30 days, or failing that its
          // reading of right now; otherwise say so.
          // ponytail: the reader may link an incident differently, so a service that drops to this mid-incident can
          // notify twice. Key notifications by the reader's ids if that is ever reported.
          const feed = await theirs();
          const seed = (await live)[s.id];
          const got = await health;
          setResults((r) => ({ ...r, [s.id]: feed ? { feed, health: got, loading: false } : seed ? { feed: seed, partial: true, loading: false } : { error: e instanceof Error ? e.message : "Failed", loading: false } }));
        }
      }),
    );
    setCheckedAt(new Date());
  }, []);

  useEffect(() => {
    if (!sources.length) return;
    refresh(sources);
    const t = setInterval(() => refresh(sources), REFRESH_MS);
    return () => clearInterval(t);
  }, [sources, refresh]);

  // What the wall shows: for a service with pinned parts, health counts only those, and open or planned
  // events that the vendor ties to other parts are left out. The detail view still gets everything (`raw`).
  const results = useMemo(() => {
    const pins = saved?.pins;
    if (!pins) return raw;
    return Object.fromEntries(
      Object.entries(raw).map(([id, r]): [string, Result] => {
        const p = pins[id];
        if (!p?.length || !r.health) return [id, r];
        const health = pinHealth(r.health, p);
        if (health === r.health) return [id, r];
        const feed = r.feed && { ...r.feed, items: r.feed.items.filter((i) => !((i.state !== "ok" || i.upcoming) && offPin(r.health, p, i.link))) };
        return [id, { ...r, health, feed, pinned: true }];
      }),
    );
  }, [raw, saved]);

  const loading = sources.some((s) => results[s.id]?.loading !== false);
  const now = checkedAt?.getTime() ?? 0;

  // F and R do what the menu does. Not while typing, with a modifier held, or with a dialog or menu open.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]") || document.querySelector("[role=dialog], [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (k === "f") toggleFull();
      else if (k === "r") refresh(sources);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [refresh, sources]);

  const all = useMemo(
    () => sources.flatMap((source) => (results[source.id]?.feed?.items ?? []).map((item) => ({ source, item }))),
    [sources, results],
  );
  const open = all.filter(({ item }) => item.state !== "ok" && !item.upcoming);
  const down = new Set(open.filter((o) => o.item.state === "incident").map((o) => o.source.id));

  const recent = useMemo(
    () =>
      all
        .filter(({ item }) => now && item.kind === "incident" && item.state === "ok" && now - item.date.getTime() < 14 * DAY_MS)
        .sort((a, b) => b.item.date.getTime() - a.item.date.getTime())
        .slice(0, 24),
    [all, now],
  );
  const planned = useMemo(
    () =>
      Object.values(
        Object.groupBy(
          all.filter(({ item }) => now && item.upcoming && item.date.getTime() > now && item.date.getTime() - now < DAY_MS).sort((a, b) => a.item.date.getTime() - b.item.date.getTime()),
          (x) => x.source.id,
        ),
      )
        .map((g) => ({ ...g![0], n: g!.length }))
        .slice(0, 6),
    [all, now],
  );
  const week = useMemo(() => {
    const inc = all
      .filter(({ item }) => item.kind === "incident" && !item.upcoming && now - item.start.getTime() < 7 * DAY_MS)
      .map((x) => ({ ...x, ms: (x.item.end?.getTime() ?? now) - x.item.start.getTime() }));
    const longest = inc.toSorted((a, b) => b.ms - a.ms)[0];
    const most = Object.entries(Object.groupBy(inc, (x) => x.source.name)).sort((a, b) => b[1]!.length - a[1]!.length)[0];
    return { count: inc.length, longest: longest && longest.ms > 60_000 ? longest : undefined, most: most && { name: most[0], n: most[1]!.length } };
  }, [all, now]);

  const toggle = (id: string, on: boolean) => setSaved((s) => s && { ...s, ids: on ? [...s.ids, id] : s.ids.filter((x) => x !== id) });
  const remove = (s: Source) => {
    setSaved((x) => x && { ...x, ids: x.ids.filter((i) => i !== s.id), custom: x.custom.filter((c) => c.id !== s.id), pins: { ...x.pins, [s.id]: [] }, order: x.order?.filter((i) => i !== s.id) });
    setSelected(null);
  };
  // Put one service where another is now. The whole wall's order is saved, so nothing else shifts when a service is added later.
  // Before anything is arranged a crowded wall is shown newest-incident-first, so the move starts from what is on screen.
  const place = (id: string, onto: string) => setSaved((x) => x && { ...x, order: moved(inSlots(sources.map((s) => s.id), ordered.map((s) => s.id)), id, onto) });
  const addCustom = (s: Source) => setSaved((x) => x && { ...x, custom: [...x.custom, s] });

  const away = useMemo(() => (since ? missed(all, since) : []), [all, since]);
  // One line per service with something open: its incident if it has one, else its maintenance. Incidents first, oldest first.
  const rank = (x: (typeof open)[number]) => (x.item.state === "incident" ? 0 : 1);
  const nowRows = Object.values(Object.groupBy(open, (o) => o.source.id))
    .map((g) => ({ ...g!.toSorted((a, b) => rank(a) - rank(b) || a.item.start.getTime() - b.item.start.getTime())[0], n: g!.length }))
    .sort((a, b) => rank(a) - rank(b) || a.item.start.getTime() - b.item.start.getTime());
  const lastEnd = Math.max(0, ...all.filter(({ item }) => item.kind === "incident" && item.state === "ok").map(({ item }) => (item.end ?? item.date).getTime()));
  const quietMs = lastEnd ? (clock?.getTime() ?? now) - lastEnd : undefined;
  const quietFor = quietMs === undefined ? undefined : quietMs < DAY_MS ? ([Math.max(1, Math.floor(quietMs / 3_600_000)), quietMs < 2 * 3_600_000 ? "hour" : "hours"] as const) : ([Math.floor(quietMs / DAY_MS), quietMs < 2 * DAY_MS ? "day" : "days"] as const);
  const rail = useAutoTop(RAIL_RETURN_MS, `${recent.length} ${planned.length} ${away.length} ${allRecent}`);
  // Open incidents get the big cards on top; everything else shares the grid below.
  const hot = sources.filter((s) => down.has(s.id));
  const calm = saved ? sources.filter((s) => !down.has(s.id)) : Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: "" }) as Source);
  const tick = clock?.getTime() ?? now;

  // Full tiles while they stay readable. Past that, the quietest services shrink to one-line chips so the rest keep their room.
  const [areaRef, area] = useBox();
  const keep = !saved ? calm.length : isWall() ? tilesThatFit(calm.length, area.w, area.h) : Math.min(calm.length, 6);
  const quiet = (s: Source) => (results[s.id]?.feed && currentState(results[s.id].feed!) === "ok" ? 1 : 0);
  const lastAt = (s: Source) => results[s.id]?.feed?.items.find((i) => i.kind === "incident")?.date.getTime() ?? 0;
  // On a crowded wall anything not quiet (maintenance, a failed read) gets a full tile before a quiet service does.
  // Not yet arranged: those first, then the newest incident. Arranged: the same services get the tiles, but they are
  // shown in the person's order. A second sort here could undo a drop and leave the page and React disagreeing about
  // where each tile is, because the drag library has already moved it.
  const ordered = keep >= calm.length ? calm : saved?.order ? fullFirst(calm, keep, quiet) : calm.toSorted((a, b) => quiet(a) - quiet(b) || lastAt(b) - lastAt(a));
  const tiles = ordered.slice(0, keep);
  const chips = ordered.slice(keep);
  const grid = useFitGrid(tiles.length);

  const ready = saved && checkedAt;
  const unread = sources.filter((s) => results[s.id]?.error).length;
  const summaryState: State = down.size ? "incident" : open.length ? "maintenance" : "ok";
  const summary = !ready
    ? "Checking your services"
    : verdict({
        total: sources.length,
        down: hot.map((s) => {
          const first = open.filter((o) => o.source.id === s.id && o.item.state === "incident").toSorted((a, b) => a.item.start.getTime() - b.item.start.getTime())[0]?.item;
          // Feeds with a single time per incident only know the latest update, so no duration is claimed for them.
          return { name: s.name, for: first?.steps.length ? dur(tick - first.start.getTime()) : undefined };
        }),
        maint: [...new Set(open.filter((o) => o.item.state === "maintenance" && !down.has(o.source.id)).map((o) => o.source.name))],
        unread,
      });

  // Most people keep this in a background tab: say the state in the tab itself.
  const tabState = !ready ? "" : down.size ? `${down.size === 1 ? hot[0].name : `${down.size} services`}: open incident` : unread ? "blind" : "ok";
  useEffect(() => {
    if (!tabState) return;
    document.title = tabState === "ok" || tabState === "blind" ? "statuswire" : `${tabState} · statuswire`;
    const color = tabState === "ok" ? "#4cc38a" : tabState === "blind" ? "#8b8b8b" : "#e5484d";
    const href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="${color}"/></svg>`)}`;
    const links = document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']");
    for (const l of links.length ? links : [document.head.appendChild(Object.assign(document.createElement("link"), { rel: "icon" }))]) {
      l.removeAttribute("sizes");
      l.type = "image/svg+xml";
      l.href = href;
    }
  }, [tabState]);

  // Tell the person when an incident opens or closes, if they asked. Nothing on the first reading.
  const seen = useRef<Map<string, { name: string; title: string; link: string }> | null>(null);
  useEffect(() => {
    if (!checkedAt) return;
    const cur = new Map(
      open.filter((o) => o.item.state === "incident").map((o) => [`${o.source.id}|${o.item.link || o.item.title}`, { name: o.source.name, title: o.item.title, link: o.item.link || o.source.page }]),
    );
    const prev = seen.current;
    seen.current = cur;
    if (!prev || !notify || !("Notification" in window) || Notification.permission !== "granted") return;
    const { opened, resolved } = incidentChanges(prev, cur, new Set(sources.filter((s) => results[s.id]?.feed).map((s) => s.id)));
    for (const [list, what] of [[opened, "new incident"], [resolved, "resolved"]] as const) {
      for (const x of list) new Notification(`${x.name}: ${what}`, { body: x.title, tag: x.link + what });
    }
    // Runs once per completed check; the rest is read as it stands at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkedAt]);

  return (
    // Locked to the viewport on desktop so it can sit on a wall screen without scrolling. Phones scroll normally.
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b px-5 py-2">
        {/* On a wall the status line leads; the name only matters while setting it up. */}
        {!fullscreen && (
          <>
            <div className="flex items-center gap-2">
              <Signal state="ok" className="size-2.5" />
              <span className="text-[17px] font-medium tracking-tight">statuswire</span>
            </div>
            <div className="hidden h-5 w-px bg-border md:block" />
          </>
        )}
        <div className="flex min-w-0 items-center gap-2.5 max-md:order-last max-md:w-full">
          {ready && (unread && summaryState === "ok" ? <span className="size-2 shrink-0 rounded-full bg-muted-foreground/50" /> : <Signal state={summaryState} live />)}
          <h1 className="truncate text-[15px] font-medium">{summary}</h1>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {clock && <span className="hidden pr-3 font-mono text-sm tabular-nums md:inline">{utcTime(clock)}</span>}
          {/* The freshness line is the refresh button: the wall checks itself, so a manual check is the rare case. */}
          {checkedAt && clock && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Check again"
              onClick={() => refresh(sources)}
              disabled={loading}
              className="hidden font-mono text-xs font-normal text-muted-foreground tabular-nums md:inline-flex"
            >
              {loading ? "checking" : `checked ${ago(checkedAt, clock.getTime())}`}
            </Button>
          )}
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="icon" aria-label="More" />}>
              <EllipsisIcon className="size-4" strokeWidth={1.5} />
            </MenuTrigger>
            <MenuPopup align="end" className="min-w-56">
              <MenuCheckboxItem variant="switch" checked={notify} onCheckedChange={toggleNotify}>
                Notify me about incidents
              </MenuCheckboxItem>
              <MenuCheckboxItem variant="switch" checked={railOpen} onCheckedChange={toggleRail} className="max-lg:hidden">
                Side panel
              </MenuCheckboxItem>
              <MenuSeparator />
              <MenuGroup>
                <MenuGroupLabel>Theme</MenuGroupLabel>
                <MenuRadioGroup value={theme} onValueChange={setTheme}>
                  <MenuRadioItem value="system">System</MenuRadioItem>
                  <MenuRadioItem value="light">Light</MenuRadioItem>
                  <MenuRadioItem value="dark">Dark</MenuRadioItem>
                </MenuRadioGroup>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem className="max-lg:hidden" onClick={toggleFull}>
                {fullscreen ? "Exit full screen" : "Full screen"} <MenuShortcut>F</MenuShortcut>
              </MenuItem>
              <MenuItem onClick={() => refresh(sources)} disabled={loading}>
                Check again <MenuShortcut>R</MenuShortcut>
              </MenuItem>
            </MenuPopup>
          </Menu>
          {/* A wall display doesn't need editing controls; leave full screen to add services. */}
          {saved && !fullscreen && <AddDialog saved={saved} onToggle={toggle} onAddCustom={addCustom} onRemove={remove} />}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 flex-1 flex-col lg:min-w-0">
          <main className="flex min-h-0 flex-1 flex-col">
            {saved && sources.length === 0 ? (
              <div className="grid h-full min-h-80 place-items-center p-8 text-center">
                <div>
                  <p className="font-medium">No services yet</p>
                  <p className="mt-1 text-sm text-muted-foreground">Add popular status pages, or paste any RSS or Atom feed</p>
                </div>
              </div>
            ) : (
              <>
                {hot.length > 0 && (
                  <div className={cn("flex min-h-0 gap-px border-b bg-border max-lg:flex-col", calm.length ? "lg:flex-[42_1_0%]" : "lg:flex-1")}>
                    {hot.map((s) => (
                      <IncidentCard key={s.id} source={s} result={results[s.id]} tick={tick} onOpen={() => setSelected(s)} />
                    ))}
                  </div>
                )}
                {/* Tile wall: edge to edge, hairline seams. Rows of tiles; a short last row stretches so there are no empty cells. */}
                <div ref={areaRef} className={cn("flex min-h-0 flex-col", hot.length ? "lg:flex-[58_1_0%]" : "lg:flex-1", !calm.length && "hidden")}>
                 <div ref={grid.ref} className={cn("min-h-0 lg:flex-1", !tiles.length && "hidden")}>
                  <DragDropProvider
                    onDragEnd={(e) => {
                      const from = e.operation.source;
                      const onto = isSortable(from) && tiles[from.index];
                      if (!e.canceled && onto && onto.id !== from.id) place(String(from.id), onto.id);
                    }}
                  >
                  {/* One container for every tile, so a tile can be dragged from one row to another without leaving its parent.
                      Tiles wrap into rows and grow, which is what stretches a short last row. */}
                  <div
                    className="gap-px bg-border max-lg:grid sm:max-lg:grid-cols-2 lg:flex lg:h-full lg:flex-wrap"
                    style={{ "--cols": grid.cols, "--rows": grid.rows } as React.CSSProperties}
                  >
                    {tiles.map((s, i) => (
                      <Tile key={s.id} source={s} result={results[s.id]} tick={tick} box={grid.box} index={i} movable={!!saved && !fullscreen} onOpen={() => setSelected(s)} />
                    ))}
                  </div>
                  </DragDropProvider>
                 </div>
                  {chips.length > 0 && (
                    <div className={cn("grid shrink-0 grid-cols-[repeat(auto-fill,minmax(176px,1fr))] overflow-y-auto lg:max-h-full", tiles.length > 0 && "border-t")}>
                      {chips.map((s) => (
                        <Chip key={s.id} source={s} result={results[s.id]} tick={tick} onOpen={() => setSelected(s)} />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </main>
          {ready && sources.length > 0 && (
            <section className="shrink-0 border-t lg:h-[84px]">
              <AllLane sources={sources} results={results} now={tick} onOpen={setSelected} />
            </section>
          )}
        </div>

        {/* Rail: what needs attention, most urgent first: now, next, what you missed, the week, the recent past. Drifts back to the top after a pause. */}
        <Button
          variant="ghost"
          aria-label={railOpen ? "Hide side panel" : "Show side panel"}
          aria-expanded={railOpen}
          onClick={toggleRail}
          className="h-auto! w-3.5 shrink-0 self-stretch rounded-none border-0 border-l p-0 text-muted-foreground/60 hover:text-foreground max-lg:hidden"
        >
          {railOpen ? <ChevronRightIcon className="size-3" strokeWidth={1.5} /> : <ChevronLeftIcon className="size-3" strokeWidth={1.5} />}
        </Button>
        <aside className={cn("flex shrink-0 flex-col border-t bg-background lg:w-[340px] lg:border-t-0 lg:border-l", !railOpen && "lg:hidden")}>
          <div
            ref={rail.ref}
            onScroll={rail.onScroll}
            onPointerEnter={rail.hold}
            onPointerLeave={rail.release}
            className={cn("rail relative min-h-0 flex-1 overflow-y-auto px-5 py-4", rail.more && "[mask-image:linear-gradient(to_bottom,black_88%,transparent)]")}
          >
            {!ready ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : (
              <>
                {/* Now: the largest thing here. The wall's cards carry the detail, so this is an index: one line per service with something open. */}
                <RailSection>
                  {nowRows.length === 0 ? (
                    <BigLine n={quietFor?.[0]} unit={quietFor ? `${quietFor[1]} ${unread ? "since the last incident we could see" : "all clear"}` : unread ? "Nothing open that we could see" : "All clear"} />
                  ) : (
                    <>
                      <BigLine
                        n={down.size || nowRows.length}
                        tone={down.size ? "text-sig-down" : "text-sig-maint"}
                        unit={down.size ? `open ${down.size === 1 ? "incident" : "incidents"}${nowRows.length > down.size ? ` · ${nowRows.length - down.size} in maintenance` : ""}` : "in maintenance"}
                      />
                      <ul className="mt-3">
                        {nowRows.map(({ source, item, n }) => (
                          <li key={source.id}>
                            <button type="button" onClick={() => setSelected(source)} className={cn(RAIL_ROW, "flex w-full items-center gap-2.5 text-left text-[13px]")}>
                              <Signal state={item.state} live />
                              <span className="shrink-0 font-medium">{source.name}</span>
                              <span className="truncate text-secondary-foreground">
                                {item.phase || LABEL[item.state]}
                                {n > 1 && ` +${n - 1}`}
                              </span>
                              {/* Only where the feed gives real update times: one with a single time per incident knows only its latest update. */}
                              {item.state === "incident" && item.steps.length > 0 && (
                                <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{dur(tick - item.start.getTime())}</span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </RailSection>

                {planned.length > 0 && (
                  <RailSection>
                    <RailHead n={planned.reduce((n, p) => n + p.n, 0)}>Next 24 hours</RailHead>
                    <ol>
                      {planned.map(({ source, item, n }) => (
                        <RailRow key={source.id + item.link + item.date.getTime()} source={source} item={item} meta={`in ${dur(item.date.getTime() - tick)}`} more={n > 1 ? `+${n - 1} more` : undefined} />
                      ))}
                    </ol>
                  </RailSection>
                )}

                {away.length > 0 && (
                  <RailSection>
                    <RailHead n={away.length}>
                      Since you last looked
                      <Button variant="ghost" size="xs" className="ml-2 text-muted-foreground" onClick={() => setSince(null)}>
                        Clear
                      </Button>
                    </RailHead>
                    <ol>
                      {away.map(({ source, item, what, at }) => (
                        <RailRow key={source.id + item.link + item.date.getTime()} source={source} item={item} dot={what === "opened" ? "incident" : "ok"} meta={`${what} ${ago(at, tick)}`} />
                      ))}
                    </ol>
                  </RailSection>
                )}

                <RailSection>
                  <RailHead>Last 7 days</RailHead>
                  <dl className="grid grid-cols-3 gap-3">
                    <Figure label="incidents">{week.count}</Figure>
                    {week.longest && <Figure label="longest" by={week.longest.source.name}>{dur(week.longest.ms)}</Figure>}
                    {week.most && week.most.n > 1 && <Figure label="most" by={week.most.name}>{week.most.n}</Figure>}
                  </dl>
                </RailSection>

                {recent.length > 0 && (
                  <RailSection>
                    <RailHead>Recently resolved</RailHead>
                    <ol>
                      {recent.slice(0, allRecent ? undefined : RECENT_SHOWN).map(({ source, item }) => {
                        const took = item.end ? item.end.getTime() - item.start.getTime() : 0;
                        return (
                          <RailRow
                            key={source.id + item.link + item.date.getTime()}
                            source={source}
                            item={item}
                            meta={`${took > 60_000 ? `${dur(took)} · ` : ""}${utcDay(item.date)}`}
                          />
                        );
                      })}
                    </ol>
                    {recent.length > RECENT_SHOWN && (
                      <Button variant="ghost" size="xs" className="mt-1 -ml-2 text-muted-foreground" onClick={() => setAllRecent((x) => !x)}>
                        {allRecent ? "Show fewer" : `Show all ${recent.length}`}
                      </Button>
                    )}
                  </RailSection>
                )}
              </>
            )}
          </div>
        </aside>
      </div>

      <DetailDialog
        source={selected}
        result={selected ? raw[selected.id] : undefined}
        pins={(selected && saved?.pins?.[selected.id]) || []}
        onPins={(next) => selected && setSaved((x) => x && { ...x, pins: { ...x.pins, [selected.id]: next } })}
        now={now}
        onClose={() => setSelected(null)}
        onRemove={remove}
        // For keyboards and phones, and for chips, which cannot be dragged: step a service one place along the wall.
        // Steps among the tiles and chips as shown. A service with an open incident sits in its own card above, out of the order.
        onMove={fullscreen || !selected || !ordered.includes(selected) ? undefined : (by) => {
          const to = ordered[ordered.indexOf(selected) + by];
          if (to) place(selected.id, to.id);
        }}
        place={selected ? [ordered.indexOf(selected), ordered.length] : [0, 0]}
      />
    </div>
  );
}

const RECENT_SHOWN = 5;
const RAIL_ROW = "-mx-2 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-foreground/[0.04]";

// The rail reads top to bottom by urgency. Each block is a section; one with nothing to say is not drawn.
function RailSection({ children }: { children: React.ReactNode }) {
  return <section className="border-t py-4 first:border-t-0 first:pt-0 last:pb-0">{children}</section>;
}

function RailHead({ children, n }: { children: React.ReactNode; n?: number }) {
  return (
    <h2 className="mb-1.5 flex items-center text-[13px] font-medium">
      {children}
      {n !== undefined && <span className="ml-auto font-mono text-xs font-normal text-muted-foreground tabular-nums">{n}</span>}
    </h2>
  );
}

// The rail's one big figure, in the tiles' own style: how long it has been quiet, or how many things are open.
function BigLine({ n, unit, tone }: { n?: number; unit: string; tone?: string }) {
  return (
    <p className="flex items-baseline gap-2 leading-none">
      {n !== undefined && <span className={cn("text-[44px] font-medium tracking-tight tabular-nums", tone)}>{n}</span>}
      <span className={n === undefined ? "text-[15px]" : "text-muted-foreground"}>{unit}</span>
    </p>
  );
}

function Figure({ label, by, children }: { label: string; by?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dd className="truncate text-[22px] leading-tight font-medium tracking-tight tabular-nums">{children}</dd>
      <dt className="truncate text-xs text-muted-foreground">
        {label}
        {by && <span className="block truncate text-secondary-foreground">{by}</span>}
      </dt>
    </div>
  );
}

function RailRow({ source, item, meta, more, dot }: { source: Source; item: Item; meta: string; more?: string; dot?: State }) {
  return (
    <li>
      <a href={item.link || source.page} target="_blank" rel="noreferrer" className={cn(RAIL_ROW, "block")}>
        <span className="flex items-baseline justify-between gap-2 text-xs">
          <span className="flex min-w-0 items-center gap-2 font-medium">
            {dot && <Signal state={dot} className="size-1.5" />}
            <span className="truncate">{source.name}</span>
          </span>
          <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{meta}</span>
        </span>
        <span className="flex items-baseline justify-between gap-2 text-[13px] text-secondary-foreground">
          <span className="line-clamp-1">{item.title}</span>
          {more && <span className="shrink-0 text-xs text-muted-foreground">{more}</span>}
        </span>
      </a>
    </li>
  );
}

// ---------- 30-day strip ----------

// The one hover treatment in the app: a styled card, never the browser's own tooltip.
function Hint({ render, children, className }: { render: React.ReactElement; children: React.ReactNode; className?: string }) {
  return (
    <PreviewCard>
      <PreviewCardTrigger delay={80} closeDelay={60} render={render} />
      <PreviewCardPopup sideOffset={10} className={cn("w-auto max-w-80 flex-col gap-1.5 p-3 text-left text-xs text-pretty", className)}>
        {children}
      </PreviewCardPopup>
    </PreviewCard>
  );
}

type Day = { start: number; items: Item[]; covered: boolean };

function buildDays(items: Item[], now: number): Day[] {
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

function Strip({ items, now, className }: { items: Item[]; now: number; className?: string }) {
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
                    <li key={i.link + i.date.getTime()} className="flex items-baseline gap-2">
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

const TL_PAST = 7 * DAY_MS;
const TL_FUTURE = 48 * 3_600_000; // two days ahead, for planned maintenance
const POINT_PAD = 15 * 60_000; // feeds with a single time per incident: treat it as ±15 min

type Bar = { i: Item; from: number; to: number };

const tlPct = (t: number, now: number) => {
  const from = now - TL_PAST;
  const to = now + TL_FUTURE;
  return ((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100;
};

function barsFor(items: Item[], now: number): Bar[] {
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

const barTone = (i: Item) =>
  i.upcoming
    ? "border border-dashed border-sig-maint/70 bg-sig-maint/15"
    : i.kind === "maintenance"
      ? "bg-sig-maint/50"
      : i.state === "incident"
        ? "bg-sig-down"
        : "bg-sig-down/45";
const barTitle = (name: string, i: Item) =>
  `${name}: ${i.title}\n${utcDay(i.start)} ${utcTime(i.start)}${i.end && i.end > i.start ? ` – ${utcTime(i.end)}` : ""}`;
const barBox = (b: Bar, now: number) => ({ left: `${tlPct(b.from, now)}%`, width: `max(3px, ${tlPct(b.to, now) - tlPct(b.from, now)}%)` });

// A service's own week. Lives inside a tile (a button), so bars are spans: hover shows the card, a click falls through to the tile.
function Lane({ source, items, now, className }: { source: Source; items: Item[]; now: number; className?: string }) {
  return (
    <div className={cn("relative h-[clamp(8px,4cqh,14px)] w-full", className)} role="img" aria-label="Last 7 days">
      <span className="absolute inset-x-0 top-1/2 h-px bg-tick" />
      {barsFor(items, now).map((b) => (
        <BarCard key={b.i.link + b.i.date.getTime()} bar={b} source={source} now={now} className={cn("inset-y-0", barTone(b.i))} />
      ))}
      <span className="absolute -inset-y-0.5 w-px bg-foreground/50" style={{ left: `${tlPct(now, now)}%` }} />
    </div>
  );
}

// One bar on the shared timeline. Hovering says what it is; clicking opens that service's history, and the card says so.
function BarCard({ bar, source, now, onOpen, className }: { bar: Bar; source: Source; now: number; onOpen?: (s: Source) => void; className: string }) {
  const cls = cn("absolute rounded-[2px] outline-offset-2 transition-[filter] duration-150 hover:brightness-125 focus-visible:outline-2 focus-visible:outline-ring", className);
  const i = bar.i;
  const maint = i.kind === "maintenance";
  const label = i.upcoming ? "Planned maintenance" : maint ? (i.state === "ok" ? "Maintenance, completed" : "Maintenance under way") : i.state === "incident" ? "Open incident" : "Resolved incident";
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

type Span = { id: string; from: number; to: number };

// Stretches of time when two or more services had an incident at the same moment.
function together(spans: Span[]) {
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
function AllLane({ sources, results, now, onOpen }: { sources: Source[]; results: Record<string, Result>; now: number; onOpen: (s: Source) => void }) {
  const bars = sources.flatMap((s) =>
    barsFor(results[s.id]?.feed?.items ?? [], now)
      .filter((b) => b.i.kind === "incident" && !b.i.upcoming)
      .map((b) => ({ ...b, s })),
  );
  const maint = sources.flatMap((s) =>
    barsFor(results[s.id]?.feed?.items ?? [], now)
      .filter((b) => b.i.kind === "maintenance")
      .map((b) => ({ ...b, s })),
  );
  const bands = together(bars.map((b) => ({ id: b.s.id, from: b.from, to: b.to }))).filter((b) => b.to >= now - TL_PAST);
  const days: number[] = [];
  for (let d = Math.ceil((now - TL_PAST) / DAY_MS) * DAY_MS; d < now + TL_FUTURE; d += DAY_MS) days.push(d);

  return (
    <div className="flex h-full min-h-20 flex-col px-5 pt-2.5 pb-3">
      <div className="flex items-baseline gap-4 pb-1.5 text-[11px] text-muted-foreground">
        <h2 className="text-xs text-secondary-foreground">Last 7 days and the next 2, all services</h2>
        <span className="ml-auto inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down/45" />Incident</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-sig-down" />Open</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] bg-foreground/[0.08] ring-1 ring-sig-down/40" />Several at once</span>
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
              key={b.s.id + b.i.link + b.i.date.getTime()}
              bar={b}
              source={b.s}
              now={now}
              onOpen={onOpen}
              className={cn("top-[2px] bottom-[8px]", b.i.state === "incident" ? "bg-sig-down" : "bg-sig-down/40")}
            />
          ))}
          {maint.map((b) => (
            <BarCard
              key={b.s.id + b.i.link + b.i.date.getTime()}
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

const STAGES = ["Investigating", "Identified", "Monitoring", "Resolved"];
const stageOf = (phase: string) => (/identif/i.test(phase) ? 1 : /monitor|verif/i.test(phase) ? 2 : /resolv/i.test(phase) ? 3 : 0);

function dur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// Typical time to resolve for this service, from its own feed. Needs real start/end times.
function typical(items: Item[]) {
  const d = items
    .filter((i) => i.kind === "incident" && i.end && i.end.getTime() - i.start.getTime() > 60_000)
    .map((i) => i.end!.getTime() - i.start.getTime())
    .sort((a, b) => a - b);
  return d.length >= 3 ? d[d.length >> 1] : undefined;
}

// What a service's own feed says about its recent record.
function record(past: Item[], tick: number, known?: number) {
  const inc = past.filter((i) => i.kind === "incident");
  // ponytail: feeds hold their last ~25-60 events, so a busy feed covers fewer than 30 days; count over what it covers
  const oldest = past.length ? Math.min(...past.map((i) => i.date.getTime())) : tick;
  const days = Math.min(30, Math.max(1, Math.ceil((tick - oldest) / DAY_MS)));
  const last = inc.find((i) => i.state === "ok");
  const took = last?.end ? last.end.getTime() - last.start.getTime() : 0;
  return { last, took: took > 60_000 ? took : undefined, days, count: inc.filter((i) => tick - i.start.getTime() < days * DAY_MS).length, usual: known ?? typical(past) };
}

const PART: Record<PartStatus, string> = {
  ok: "bg-sig-ok/55",
  degraded: "bg-sig-down",
  "partial outage": "bg-sig-down",
  outage: "bg-sig-down",
  maintenance: "bg-sig-maint",
};

// The vendor's own parts (API, dashboard, regions…), troubled ones first, as many as the tile has room for.
function Parts({ health, rows, cols }: { health: Health; rows: number; cols: number }) {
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
function Earlier({ items }: { items: Item[] }) {
  return (
    <ol className="text-xs leading-5">
      {items.map((i) => (
        <li key={i.link + i.date.getTime()} className="flex min-w-0 gap-3">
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
const HOT = "bg-linear-to-b from-sig-down/[0.14] to-transparent to-55% hover:from-sig-down/[0.18]";
// Maintenance under way: the same idea in blue, fainter and shorter, with no top line, so it never competes with an incident.
const COOL = "bg-linear-to-b from-sig-maint/[0.10] to-transparent to-45% hover:from-sig-maint/[0.14]";

// A tile's share of the wall on a desktop: one column wide and one row tall, less the 1px seams. It may grow, never shrink.
const IN_GRID = "lg:h-[calc((100%-(var(--rows)-1)*1px)/var(--rows))] lg:shrink-0 lg:basis-[calc((100%-(var(--cols)-1)*1px)/var(--cols)-1px)]";

const TILE =
  "group relative flex max-lg:min-h-56 min-w-0 flex-1 basis-0 flex-col overflow-hidden bg-background text-left @container tile transition-colors duration-150 hover:bg-card focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

function Tile({ source, result, tick, box, index, movable, onOpen }: { source: Source; result?: Result; tick: number; box: Box; index: number; movable: boolean; onOpen: () => void }) {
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
  const state = feed ? currentState(feed) : undefined;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const active = past.find((i) => i.state === "incident");
  const maintNow = past.filter((i) => i.state === "maintenance");
  const rec = record(past, tick, result?.health?.resolve?.usual);
  const planned = feed?.items
    .filter((i) => i.upcoming && i.date.getTime() > tick)
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];

  // Decide what fits. These mirror the CSS sizes below closely enough to count whole rows.
  const min = Math.min(box.w, box.h);
  const pad = Math.min(28, Math.max(12, min * 0.05));
  const showLane = box.h >= 120;
  // One maintenance line at most: work under way now, otherwise the next planned window.
  const noteH = maintNow.length || planned ? 24 : 0;
  const showFacts = box.h >= 165 + noteH && !active;
  const used = pad * 2 + Math.min(34, Math.max(15, box.w * 0.065)) * 1.3 + Math.min(72, Math.max(26, min * 0.14)) + (showFacts ? 50 : 0) + noteH + (showLane ? 28 : 0) + (active ? 40 : 0);
  const rows = Math.min(7, Math.floor((box.h - used - 20) / 20));
  const cols = Math.max(1, Math.floor((box.w - pad * 2) / 150));

  return (
    <button
      ref={movable ? ref : undefined}
      type="button"
      onClick={onOpen}
      className={cn(TILE, IN_GRID, state === "incident" && HOT, state === "maintenance" && COOL, isDragging && "z-20 shadow-2xl ring-1 ring-border")}
    >
      {state === "incident" && <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />}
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
            <Signal state={state} live={state !== "ok"} className="size-[clamp(8px,2.4cqw,14px)]" />
          ) : (
            <span className="size-2 rounded-full bg-muted-foreground/40" />
          )}
          <span className="truncate text-[clamp(15px,6.5cqw,34px)] font-medium leading-tight tracking-tight">{source.name}</span>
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
            {health ? <Parts health={health} rows={rows} cols={cols} /> : <Earlier items={past.filter((i) => i !== rec.last && i !== active).slice(0, rows)} />}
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
          ) : (
            <Quiet since={rec.last ? (rec.last.end ?? rec.last.date).getTime() : undefined} tick={tick} />
          )}

          {result.partial && !result.loading && <p className="tile-since mt-[clamp(6px,2.5cqh,12px)] text-[clamp(11px,2.8cqw,13px)] text-muted-foreground">Live state only. Its history could not be read from here</p>}
          {showFacts && rec.last && !result.partial && (
            <dl className="mt-[clamp(8px,3cqh,14px)] space-y-0.5 text-[clamp(11px,2.9cqw,13px)] leading-snug">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="truncate text-secondary-foreground">{rec.last.title}</dt>
                {rec.took && <dd className="shrink-0 font-mono text-muted-foreground tabular-nums">took {dur(rec.took)}</dd>}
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
function Chip({ source, result, tick, onOpen }: { source: Source; result?: Result; tick: number; onOpen: () => void }) {
  const feed = result?.feed;
  const state = feed ? currentState(feed) : undefined;
  const last = feed?.items.find((i) => !i.upcoming && i.kind === "incident" && i.state === "ok");
  const q = last ? tick - (last.end ?? last.date).getTime() : undefined;
  const note = result?.error ? "no feed" : state === "maintenance" ? "maintenance" : q === undefined ? "" : q < DAY_MS ? `${Math.max(1, Math.floor(q / 3_600_000))}h` : `${Math.floor(q / DAY_MS)}d`;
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
          <span className={cn("ml-auto shrink-0 font-mono text-[11px] tabular-nums", state === "maintenance" ? "text-sig-maint" : "text-muted-foreground")}>{note}</span>
        </button>
      }
    >
      <p className="flex items-center gap-2 text-[13px] font-medium">
        <Logo source={source} small />
        {source.name}
      </p>
      <p className="text-secondary-foreground">
        {result?.error ? "The feed could not be read" : state === "maintenance" ? "Planned maintenance under way" : state === "incident" ? "Open incident" : q !== undefined ? `Quiet for ${dur(q)}` : state ? "No incidents on record" : "Loading"}
      </p>
      {last && <p className="line-clamp-2 text-muted-foreground">Last incident: {last.title}</p>}
    </Hint>
  );
}

// Text that fills the height it is given and stops on a whole line, with an ellipsis. With no room for even one line it shows nothing.
function FitLines({ children, className }: { children: string; className?: string }) {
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
function IncidentCard({ source, result, tick, onOpen }: { source: Source; result?: Result; tick: number; onOpen: () => void }) {
  const past = result?.feed?.items.filter((i) => !i.upcoming) ?? [];
  const openNow = past.filter((i) => i.state === "incident");
  const item = openNow[0];
  if (!item) return null;
  const bad = result?.health?.bad ?? [];

  return (
    <button type="button" onClick={onOpen} className={cn(TILE, HOT, "max-lg:flex-none")}>
      <span className="absolute inset-x-0 top-0 h-[2px] bg-sig-down" />
      <div className="flex w-full flex-1 flex-col gap-[clamp(8px,3cqh,16px)] p-[clamp(14px,4cqmin,28px)] max-lg:shrink-0 lg:min-h-0">
        <div className="flex items-center gap-[clamp(8px,1.5cqw,12px)]">
          <Signal state="incident" live className="size-[clamp(9px,1.6cqw,14px)]" />
          <span className="truncate text-[clamp(18px,4.2cqw,34px)] font-medium leading-tight tracking-tight">{source.name}</span>
        </div>

        {/* One column in a narrow card; in a wide one the words sit left and the numbers right. */}
        <div className="flex flex-col gap-[clamp(8px,3cqh,16px)] lg:min-h-0 lg:flex-1 @4xl:flex-row @4xl:gap-12">
          <div className="flex flex-col gap-[clamp(6px,2.5cqh,12px)] lg:min-h-0 lg:flex-1">
            <p className="tile-title line-clamp-2 text-[clamp(15px,2.9cqw,22px)] leading-snug font-medium">{item.title}</p>
            {/* The vendor's latest words. Takes whatever room is left and ends on a whole line. */}
            <div className="tile-update flex flex-col overflow-hidden max-lg:max-h-40 lg:min-h-0 lg:flex-1">
              <FitLines className="max-w-[75ch] text-[clamp(13px,2cqw,15px)] leading-relaxed text-secondary-foreground">{item.update}</FitLines>
              {openNow.length > 1 && (
                <ul className="mt-3 shrink-0 space-y-1 text-[13px]">
                  {openNow.slice(1).map((o) => (
                    <li key={o.link + o.date.getTime()} className="flex min-w-0 items-baseline gap-2">
                      <span className="shrink-0 text-sig-down">Also open</span>
                      <span className="truncate">{o.title}</span>
                      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{dur(tick - o.start.getTime())}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col justify-end gap-[clamp(8px,3cqh,16px)] @4xl:w-[36%]">
            {bad.length > 0 && (
              <ul className="tile-since flex max-h-10 flex-wrap gap-x-4 overflow-hidden text-xs leading-5">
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

function Clock({ item, tick, usual }: { item: Item; tick: number; usual?: number }) {
  const maint = item.kind === "maintenance";
  const exact = item.steps.length > 0; // single-stamp feeds only know the latest update time
  return (
    <div className="flex shrink-0 items-end gap-3">
      <span className={cn("font-mono text-[clamp(22px,11cqmin,56px)] leading-none font-medium tabular-nums", maint ? "text-sig-maint" : "text-sig-down")}>
        {dur(tick - item.start.getTime())}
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

function Stages({ item }: { item: Item }) {
  const stage = Math.max(stageOf(item.phase), ...item.steps.map((s) => stageOf(s.phase)));
  // When each stage was first reached, from the stamped updates.
  const reached = STAGES.map((_, k) => (k === 0 ? item.start : item.steps.find((s) => stageOf(s.phase) === k)?.at));
  const exact = item.steps.length > 0;
  return (
    <ol className="tile-update grid grid-cols-4 gap-1">
      {STAGES.map((name, k) => (
        <li key={name} className="min-w-0">
          <span className={cn("block h-[clamp(3px,1cqh,5px)] rounded-full", k < stage ? "bg-sig-down/50" : k === stage ? "bg-sig-down" : "bg-tick")} />
          <span className={cn("mt-1 block truncate text-[clamp(9px,2.3cqw,12px)]", k === stage ? "text-foreground" : "text-muted-foreground")}>{name}</span>
          {exact && reached[k] && k <= stage && (
            <span className="block font-mono text-[clamp(9px,2.1cqw,11px)] text-muted-foreground tabular-nums">{utcTime(reached[k]!).replace(" UTC", "")}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function Quiet({ since, tick }: { since?: number; tick: number }) {
  const q = since === undefined ? undefined : tick - since;
  const [n, unit] = q === undefined ? [] : q < DAY_MS ? [Math.max(1, Math.floor(q / 3_600_000)), q < 2 * 3_600_000 ? "hour quiet" : "hours quiet"] : [Math.floor(q / DAY_MS), q < 2 * DAY_MS ? "day quiet" : "days quiet"];
  return n !== undefined ? (
    <p className="flex items-baseline gap-[0.35em] leading-none">
      <span className="text-[clamp(26px,14cqmin,72px)] font-medium tracking-tight tabular-nums">{n}</span>
      <span className="text-[clamp(12px,3.4cqw,17px)] text-muted-foreground">{unit}</span>
    </p>
  ) : (
    <p className="text-[clamp(12px,3.2cqw,15px)] text-muted-foreground">No incidents in this feed</p>
  );
}

// ---------- details on demand ----------

function DetailDialog({
  source,
  result,
  pins,
  onPins,
  now,
  onClose,
  onRemove,
  onMove,
  place,
}: {
  source: Source | null;
  result?: Result;
  pins: string[];
  onPins: (next: string[]) => void;
  now: number;
  onClose: () => void;
  onRemove: (s: Source) => void;
  onMove?: (by: -1 | 1) => void;
  place: [at: number, of: number];
}) {
  const feed = result?.feed;
  const health = result?.health;
  const state = feed ? currentState(feed) : undefined;
  const past = feed?.items.filter((i) => !i.upcoming) ?? [];
  const upcoming = feed?.items.filter((i) => i.upcoming) ?? [];
  const active = past.filter((i) => i.state === "incident");
  const maintNow = past.filter((i) => i.state === "maintenance");
  const hidden = feed?.items.filter((i) => (i.state !== "ok" || i.upcoming) && offPin(health, pins, i.link)).length ?? 0;
  const rec = record(past, now, health?.resolve?.usual);
  const lastEnd = rec.last && (rec.last.end ?? rec.last.date).getTime();
  const panel = "rail min-h-0 flex-1 space-y-6 overflow-y-auto p-5";
  const heading = "mb-2 text-xs text-muted-foreground";
  const status = !state
    ? (result?.error ?? "Loading")
    : state === "incident"
      ? `${active.length > 1 ? `${active.length} open incidents` : "Open incident"}`
      : state === "maintenance"
        ? "Planned maintenance under way"
        : "Operational";
  const facts: [string, string][] = feed
    ? [
        [active.length ? "Open for" : "Quiet for", active.length ? dur(now - active[active.length - 1].start.getTime()) : lastEnd ? dur(now - lastEnd) : "No incidents on record"],
        [`Incidents, last ${rec.days} ${rec.days === 1 ? "day" : "days"}`, String(rec.count)],
        ["Usually resolved in", rec.usual ? `${dur(rec.usual)}${health?.resolve ? ` · median of ${health.resolve.n}` : ""}` : "Not enough history"],
      ]
    : [];

  return (
    <Dialog open={!!source} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="h-[min(720px,calc(100dvh-2rem))] sm:max-w-3xl">
        {source && (
          <Tabs key={source.id} defaultValue="now" className="min-h-0 flex-1 gap-0">
            <div className="border-b px-5 pt-5">
              <div className="flex items-center gap-3.5 pr-10">
                <Logo source={source} />
                <div className="min-w-0">
                  <DialogTitle className="truncate">{source.name}</DialogTitle>
                  <DialogDescription className="mt-1.5 flex items-center gap-2">
                    {state && <Signal state={state} live />}
                    <span className={cn(state === "incident" && "text-sig-down", state === "maintenance" && "text-sig-maint")}>{status}</span>
                    {health && (
                      <span className="truncate text-muted-foreground">
                        · {health.affected ? `${health.affected} of ${health.total} parts affected` : `${health.total} ${health.total === 1 ? "part" : "parts"}`}
                      </span>
                    )}
                  </DialogDescription>
                </div>
              </div>

              {feed && (
                <>
                  <dl className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border">
                    {facts.map(([k, v]) => (
                      <div key={k} className="bg-popover px-3.5 py-2.5">
                        <dt className="truncate text-xs text-muted-foreground">{k}</dt>
                        <dd className="mt-0.5 truncate font-mono text-sm tabular-nums">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-4">
                    <Strip items={feed.items} now={now} className="h-6" />
                    <p className="mt-1.5 flex justify-between font-mono text-[11px] text-muted-foreground">
                      <span>{DAYS} days ago</span>
                      <span>today</span>
                    </p>
                  </div>
                </>
              )}

              <TabsList variant="underline" className="mt-3 -mb-px">
                <TabsTab value="now">Now{active.length + maintNow.length + upcoming.length > 0 && <Count n={active.length + maintNow.length + upcoming.length} />}</TabsTab>
                {health && <TabsTab value="parts">Parts you use{pins.length > 0 && <Count n={pins.length} />}</TabsTab>}
                <TabsTab value="history">History{past.length > 0 && <Count n={past.length} />}</TabsTab>
              </TabsList>
            </div>

            <TabsPanel value="now" className={panel}>
              {active.map((i) => (
                <div key={i.link + i.date.getTime()} className="rounded-xl border border-sig-down/25 bg-sig-down/[0.05] p-4">
                  <p className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-sig-down">{i.phase || LABEL[i.state]}</span>
                    <span className="font-mono text-muted-foreground tabular-nums">since {utcTime(i.date)}</span>
                  </p>
                  <p className="mt-2 font-medium">{i.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-secondary-foreground">{i.update}</p>
                </div>
              ))}

              {maintNow.length > 0 && (
                <div>
                  <h3 className={heading}>Planned maintenance under way</h3>
                  <EventList items={maintNow} source={source} />
                </div>
              )}

              {upcoming.length > 0 && (
                <div>
                  <h3 className={heading}>Planned</h3>
                  <EventList items={upcoming} source={source} />
                </div>
              )}

              {feed && active.length + maintNow.length + upcoming.length === 0 && (
                <div>
                  <p className="text-sm text-secondary-foreground">Nothing open and nothing planned</p>
                  {rec.last && (
                    <div className="mt-6">
                      <h3 className={heading}>Most recent incident</h3>
                      <EventList items={[rec.last]} source={source} />
                    </div>
                  )}
                </div>
              )}
              {!feed && <p className="text-sm text-muted-foreground">{result?.error ?? "Loading"}</p>}
            </TabsPanel>

            {health && (
              <TabsPanel value="parts" className={panel}>
                <PartPicker health={health} pins={pins} hidden={hidden} onChange={onPins} />
              </TabsPanel>
            )}

            <TabsPanel value="history" className={panel}>
              {past.length ? <EventList items={past} source={source} /> : <p className="text-sm text-muted-foreground">No events in this feed</p>}
            </TabsPanel>

            <DialogFooter className="px-5 py-3">
              <Button variant="ghost" size="sm" className="sm:mr-auto" onClick={() => onRemove(source)}>
                <XIcon className="size-3.5" strokeWidth={1.5} /> Remove from wall
              </Button>
              {onMove && place[1] > 1 && (
                <>
                  <Button variant="ghost" size="sm" disabled={place[0] <= 0} onClick={() => onMove(-1)}>
                    <ChevronLeftIcon className="size-3.5" strokeWidth={1.5} /> Move earlier
                  </Button>
                  <Button variant="ghost" size="sm" disabled={place[0] >= place[1] - 1} onClick={() => onMove(1)}>
                    Move later <ChevronRightIcon className="size-3.5" strokeWidth={1.5} />
                  </Button>
                </>
              )}
              <Button variant="outline" size="sm" render={<a href={source.page || source.url} target="_blank" rel="noreferrer" />}>
                Status page <ArrowUpRightIcon className="size-3.5" strokeWidth={1.5} />
              </Button>
            </DialogFooter>
          </Tabs>
        )}
      </DialogPopup>
    </Dialog>
  );
}

const Count = ({ n }: { n: number }) => <span className="ml-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">{n}</span>;

// Choose the parts of a service you depend on. Groups (regions, product families) open to show their children.
function PartPicker({ health, pins, hidden, onChange }: { health: Health; pins: string[]; hidden: number; onChange: (next: string[]) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const has = (k: string) => pins.includes(k);
  const toggle = (k: string) => onChange(has(k) ? pins.filter((x) => x !== k) : [...pins, k]);
  const hit = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase());
  const active = pinHealth(health, pins) !== health;
  const row = "flex min-w-0 cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-foreground/[0.04]";
  const rows = health.parts.filter((p) => hit(p.name) || p.kids?.some((k) => hit(k.name)));

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-4">
      <p className="text-sm leading-relaxed text-secondary-foreground">
        {active
          ? `The wall counts only the parts ticked here.${hidden ? ` ${hidden} current or planned ${hidden === 1 ? "event" : "events"} on other parts ${hidden === 1 ? "is" : "are"} left off the wall.` : ""}`
          : pins.length
            ? "None of your ticked parts exist on this page any more, so the wall is watching every part."
            : "Tick the parts you depend on and the wall ignores the rest of this service."}
      </p>
        {pins.length > 0 && (
          <Button variant="outline" size="xs" className="shrink-0" onClick={() => onChange([])}>
            Watch every part
          </Button>
        )}
      </div>
      {health.total > 12 && <Input size="sm" type="search" placeholder="Search parts" aria-label="Search parts" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2.5" />}
      <ul className="rounded-lg border text-[13px]">
        {rows.map((p, i) => {
          const kids = p.kids?.filter((k) => !q.trim() || hit(p.name) || hit(k.name)) ?? [];
          const some = p.kids?.filter((k) => has(pinKey(p.name, k.name))).length ?? 0;
          const head = (
            <label className={cn(row, "flex-1")}>
              <Checkbox checked={has(p.name)} indeterminate={!has(p.name) && some > 0} onCheckedChange={() => toggle(p.name)} />
              <span className={cn("size-1.5 shrink-0 rounded-full", PART[p.status])} />
              <span className="truncate">{p.name}</span>
            </label>
          );
          if (!p.kids) return <li key={i} className="flex border-b last:border-b-0">{head}</li>;
          return (
            <li key={i} className="border-b last:border-b-0">
              {/* Searching opens the matching groups; otherwise they stay folded so a page with hundreds of parts stays short. */}
              <Collapsible open={!!q.trim() || open.has(p.name)} onOpenChange={(o) => setOpen((x) => { const n = new Set(x); if (o) n.add(p.name); else n.delete(p.name); return n; })}>
                <div className="flex items-stretch">
                  {head}
                  <CollapsibleTrigger
                    aria-label={`Choose within ${p.name}`}
                    className="group flex shrink-0 cursor-pointer items-center gap-2 px-3 font-mono text-[11px] text-muted-foreground tabular-nums outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {has(p.name) ? `all ${p.kids.length}` : some ? `${some} of ${p.kids.length}` : p.kids.length}
                    <ChevronDownIcon className="size-3.5 transition-transform duration-200 group-data-panel-open:rotate-180" strokeWidth={1.5} />
                  </CollapsibleTrigger>
                </div>
                <CollapsiblePanel>
                  <ul className="border-t bg-foreground/[0.02]">
                    {kids.map((k, j) => (
                      <li key={j}>
                        <label className={cn(row, "pl-9")}>
                          <Checkbox checked={has(p.name) || has(pinKey(p.name, k.name))} disabled={has(p.name)} onCheckedChange={() => toggle(pinKey(p.name, k.name))} />
                          <span className={cn("size-1.5 shrink-0 rounded-full", PART[k.status])} />
                          <span className="truncate">{k.name}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </CollapsiblePanel>
              </Collapsible>
            </li>
          );
        })}
        {rows.length === 0 && <li className="px-3 py-2 text-muted-foreground">No part matches “{q}”</li>}
      </ul>
    </div>
  );
}

function EventList({ items, source }: { items: Item[]; source: Source }) {
  return (
    <ol className="space-y-1.5">
      {items.map((i) => (
        <li key={i.link + i.date.getTime()} className="grid grid-cols-[56px_8px_1fr_auto] items-baseline gap-3 text-sm">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{utcDay(i.date)}</span>
          <Signal
            state={i.kind === "maintenance" ? "maintenance" : i.kind === "notice" ? "ok" : "incident"}
            className={cn("translate-y-[-1px]", i.state === "ok" && !i.upcoming && "opacity-40")}
          />
          <a href={i.link || source.page} target="_blank" rel="noreferrer" className="truncate text-secondary-foreground hover:text-foreground hover:underline">
            {i.title}
          </a>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{i.end && i.end.getTime() - i.start.getTime() > 60_000 ? dur(i.end.getTime() - i.start.getTime()) : ""}</span>
        </li>
      ))}
    </ol>
  );
}

// ---------- add services: a searchable picker over the whole catalogue ----------

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

// Vendor mark from a public favicon service, on a light chip so dark marks stay visible. Falls back to the initial.
// ponytail: fetched from DuckDuckGo's icon endpoint at view time; bundle the icons into /public if that ever becomes a problem
function Logo({ source, small }: { source: Source; small?: boolean }) {
  const [bad, setBad] = useState(false);
  const domain = source.domain ?? hostOf(source.page);
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden bg-white font-medium text-neutral-700", small ? "size-[18px] rounded text-[10px]" : "size-8 rounded-lg text-sm")}>
      {bad || !domain ? (
        source.name.slice(0, 1).toUpperCase()
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`https://icons.duckduckgo.com/ip3/${domain}.ico`} alt="" loading="lazy" width={20} height={20} className={small ? "size-3" : "size-5"} onError={() => setBad(true)} />
      )}
    </span>
  );
}

const CATEGORIES = [...new Set(POPULAR.map((p) => p.category))].sort((a, b) => a.localeCompare(b));

function AddDialog({
  saved,
  onToggle,
  onAddCustom,
  onRemove,
}: {
  saved: Saved;
  onToggle: (id: string, on: boolean) => void;
  onAddCustom: (s: Source) => void;
  onRemove: (s: Source) => void;
}) {
  const [q, setQ] = useState("");
  const [view, setView] = useState("All"); // "All" | "On your wall" | "Your own feed" | a category
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [checking, setChecking] = useState(false);

  const onWall = saved.ids.length + saved.custom.length;
  const needle = q.trim().toLowerCase();
  // Typing searches everything, whatever section is open.
  const list = [...saved.custom, ...POPULAR].filter((p) =>
    needle
      ? `${p.name} ${p.category} ${p.domain ?? ""}`.toLowerCase().includes(needle)
      : view === "All"
        ? p.category !== "Custom"
        : view === "On your wall"
          ? p.category === "Custom" || saved.ids.includes(p.id)
          : p.category === view,
  );
  const count = (c: string) => POPULAR.filter((p) => p.category === c).length;

  async function submitCustom(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      const u = new URL(url.trim());
      const feed = await loadFeed(u.href); // make sure it's a real feed before saving
      const label = name.trim() || feed.title.replace(/\s*[-–|].*$/, "") || u.hostname;
      onAddCustom({ id: `custom:${u.href}`, name: label, url: u.href, page: u.origin, category: "Custom" });
      toastManager.add({ title: `${label} added`, type: "success" });
      setName("");
      setUrl("");
      setView("On your wall");
    } catch (err) {
      toastManager.add({ title: "Couldn’t add that feed", description: err instanceof Error ? err.message : String(err), type: "error" });
    } finally {
      setChecking(false);
    }
  }

  const navItem = (label: string, n?: number) => (
    <button
      key={label}
      type="button"
      onClick={() => {
        setView(label);
        setQ("");
      }}
      className={cn(
        "flex h-8 shrink-0 items-center justify-between gap-3 rounded-lg px-2.5 text-left text-[13px] whitespace-nowrap transition-colors duration-150 hover:bg-foreground/[0.05]",
        view === label && !needle ? "bg-foreground/[0.07] text-foreground" : "text-secondary-foreground",
      )}
    >
      {label}
      {n !== undefined && <span className="font-mono text-xs text-muted-foreground tabular-nums">{n}</span>}
    </button>
  );

  return (
    <Dialog>
      {/* Loud only when it is the one thing to do. Once the wall has services, it is a quiet icon beside the menu. */}
      {saved.ids.length + saved.custom.length === 0 ? (
        <DialogTrigger render={<Button size="sm" className="ml-2" />}>
          <PlusIcon className="size-4" strokeWidth={1.5} /> <span className="max-sm:hidden">Add services</span>
        </DialogTrigger>
      ) : (
        <Hint
          render={
            <DialogTrigger render={<Button variant="ghost" size="icon" aria-label="Add services" />}>
              <PlusIcon className="size-4" strokeWidth={1.5} />
            </DialogTrigger>
          }
        >
          Add services
        </Hint>
      )}
      <DialogPopup className="h-[min(760px,calc(100dvh-2rem))] sm:max-w-5xl">
        <div className="border-b px-5 pt-5 pb-4">
          <DialogTitle>Add services</DialogTitle>
          <DialogDescription className="mt-1">{POPULAR.length} status pages, each checked for a working feed. Your choices stay in this browser</DialogDescription>
          <div className="relative mt-4">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.5} />
            <Input autoFocus size="lg" placeholder="Search vendors" value={q} onChange={(e) => setQ(e.target.value)} className="[&_input]:pl-10" />
          </div>
        </div>

        <div className="flex min-h-0 flex-1 max-sm:flex-col">
          <nav className="rail flex shrink-0 gap-0.5 overflow-auto border-b p-3 sm:w-52 sm:flex-col sm:border-r sm:border-b-0">
            {navItem("All", POPULAR.length)}
            {navItem("On your wall", onWall)}
            <span className="my-2 hidden h-px shrink-0 bg-border sm:block" />
            {CATEGORIES.map((c) => navItem(c, count(c)))}
            <span className="my-2 hidden h-px shrink-0 bg-border sm:block" />
            {navItem("Your own feed")}
          </nav>

          <div className="rail min-h-0 flex-1 overflow-y-auto p-4">
            {view === "Your own feed" && !needle ? (
              <form onSubmit={submitCustom} className="max-w-md space-y-3">
                <p className="text-sm text-secondary-foreground">Paste the RSS or Atom feed of any status page</p>
                <Input placeholder="Feed URL" value={url} onChange={(e) => setUrl(e.target.value)} required type="url" />
                <Input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Most status pages publish one at <code className="font-mono text-foreground">/history.rss</code>,{" "}
                  <code className="font-mono text-foreground">/feed.rss</code> or <code className="font-mono text-foreground">/history.atom</code>
                </p>
                <Button type="submit" disabled={checking}>
                  {checking ? "Checking feed…" : "Add feed"}
                </Button>
              </form>
            ) : list.length === 0 ? (
              <div className="grid h-full place-items-center text-center">
                <div>
                  <p className="font-medium">{needle ? `No vendor matches “${q.trim()}”` : "Nothing here yet"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">If it has a status page with a feed, you can still add it</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4"
                    onClick={() => {
                      setView("Your own feed");
                      setQ("");
                    }}
                  >
                    Add your own feed
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
                {list.map((p) => {
                  const custom = p.category === "Custom";
                  const on = custom || saved.ids.includes(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => (custom ? onRemove(p) : onToggle(p.id, !on))}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors duration-150 hover:bg-foreground/[0.04] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                          on ? "border-foreground/25 bg-foreground/[0.05]" : "border-border",
                        )}
                      >
                        <Logo source={p} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{p.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{p.category}</span>
                        </span>
                        <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-sig-ok bg-sig-ok text-background" : "border-border text-transparent")}>
                          <CheckIcon className="size-3" strokeWidth={2.5} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t px-5 py-3">
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-foreground tabular-nums">{onWall}</span> on your wall
          </p>
          <DialogClose render={<Button size="sm" />}>Done</DialogClose>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
