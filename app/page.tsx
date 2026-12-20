"use client";

import { ArrowUpRightIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, EllipsisIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuShortcut, MenuTrigger } from "@/components/ui/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { POPULAR, type Source } from "@/lib/feeds";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type Health, loadHealth, offPin, pinFeed, pinHealth, pinKey } from "@/lib/health";
import { feedReader } from "@/lib/adapters";
import { currentState, type Item, loadFeed, type State } from "@/lib/parse";
import { freshness, LIVE, loadHistory, loadSeeds } from "@/lib/live";
import { entryKey, toReread } from "@/lib/reread";
import { cn } from "@/lib/utils";
import { DAYS, DAY_MS, type Result, ago, utcTime, utcDay, LABEL, Signal, type Box, Hint, Strip, AllLane, dur, record, PART, Tile, Chip, IncidentCard, Logo } from "@/components/wall";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortable } from "@dnd-kit/react/sortable";
import { desktopFits, incidentChanges, inOrder, missed, moved, tilesThatFit, verdict, inSlots, fullFirst, quietFor, openAcross } from "@/lib/wall";
import { Kbd } from "@/components/ui/kbd";
import NUMBERS from "@/lib/numbers.json";
import { decodeWall, encodeWall, shareLinks } from "@/lib/wall-link";
import { change, contents, currentWall, find, loadWalls, onWalls, type Saved, update } from "@/lib/walls";
import { PhoneWall, usePhone } from "@/components/phone-wall";
import { phoneSummary } from "@/lib/phone";
import { AppShell } from "@/components/app-shell";
import { copyBadge, hasBadge, WallEmpty } from "@/components/walls";
import { SidebarTrigger } from "@/components/ui/sidebar";

// Only on an install with accounts. NEXT_PUBLIC_MODE is fixed at build time, so an Open build drops the import and
// everything it pulls in (a static import would leave the avatar code in the bundle).
const AccountChip =
  process.env.NEXT_PUBLIC_MODE === "open" ? null : lazy(() => import("@/components/account-chip").then((m) => ({ default: m.AccountChip })));

const RAIL_KEY = "statuswire:rail";
const WAVE_MS = 900; // how long the theme wave takes to cross the page
const THEME_KEY = "statuswire:theme"; // "light" or "dark"; absent means follow the system. Read before first paint in layout.tsx
const NOTIFY_KEY = "statuswire:notify";
const SEEN_KEY = "statuswire:seen"; // when this browser last had the wall in view
const AWAY_MS = 30 * 60_000; // gone for longer than this and the rail says what changed meanwhile
const REFRESH_MS = 2 * 60 * 1000;

// This browser's walls (lib/walls.ts): the page shows the current one, and its edits go to that wall only.
const ownWall = (id?: string) => {
  const all = loadWalls();
  const w = id ? find(all, id) : currentWall(all);
  return w && { id: w.id, name: w.name.trim() || "Untitled wall", several: all.walls.length > 1, saved: contents(w) };
};

// A view link: `#w=<code>` holds a set of catalogue services by their permanent numbers (lib/numbers.json,
// lib/wall-link.ts). The part after # stays in the browser: it is not sent with the page request.
const NUMBER = NUMBERS as Record<string, number>;
const BY_NUMBER = new Map(POPULAR.map((p) => [NUMBER[p.id], p.id]));
type View = { ids: string[]; unknown: number } | { error: string };
function readLink(hash: string): View | null {
  const code = /^#w=(.*)$/.exec(hash)?.[1];
  if (code === undefined) return null;
  const d = decodeWall(code);
  if (d.unknownVersion !== undefined) return { error: "This link was made by a newer version of statuswire" };
  if (d.error) return { error: "This link is damaged or incomplete" };
  const ids = d.numbers.flatMap((n) => BY_NUMBER.get(n) ?? []);
  return { ids, unknown: d.numbers.length - ids.length };
}
// The embeddable wall (app/embed) is this same page at /embed. It only ever shows a view link, in wall mode.
const isEmbed = () => /\/embed\/?$/.test(location.pathname);
// Wall mode lays the page out as if the screen were this size, then scales it up to fill the real one, so every
// label grows with the screen: 1.5 times on 1920x1080, 3 times on 3840x2160.
const WALL_BASE = { w: 1280, h: 720 };
// `partial`: the feed holds only what the hosted reader publishes (what is open, what is planned, the last incident), not the history.

// ---------- fit N tiles into the available box without scrolling ----------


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
  const [readAt, setReadAt] = useState<Date | null>(null); // the end of the last check that read anything at all
  const [feedAt, setFeedAt] = useState<number | null>(); // when the feed service wrote its snapshot; null when it could not be read
  const [online, setOnline] = useState(true);
  const [clock, setClock] = useState<Date | null>(null);
  const [selected, setSelected] = useState<Source | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const phone = usePhone(); // below 640px the wall is one screen (components/phone-wall.tsx)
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
      if (document.visibilityState !== "visible" || isEmbed()) return;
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

  // The browser may refuse (a hidden tab, an iframe; iPhone Safari has no full screen at all), and then nothing happens.
  const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});

  // The list lives in this browser only. A view link shows its own wall instead, and never reads or writes this one.
  const [view, setView] = useState<View | null>(null);
  // Wall mode: tiles only, for a screen on a wall. `?wall` in the address opens straight into it, and the menu's
  // switch adds or removes that flag, so there is nothing to save: a reload keeps whichever the address says.
  const [wall, setWall] = useState(false);
  const [embed, setEmbed] = useState(false);
  useEffect(() => {
    const load = () => {
      const e = isEmbed();
      const read = readLink(location.hash);
      // An embed shows a view link and nothing else: never this browser's own walls, so it never touches their storage.
      const v: View | null = e && !(read && "ids" in read) ? (read ?? { error: "This embed has no wall in its link" }) : read;
      setEmbed(e);
      setWall(e || new URLSearchParams(location.search).has("wall"));
      setView(v);
      if (v) setMine(null);
      setSaved(v ? { ids: "ids" in v ? v.ids : [], custom: [] } : showOwn());
    };
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);
  // Which of this browser's walls is on screen: edits are saved to it, even if another tab makes a different wall current.
  const [mine, setMine] = useState<{ id: string; name: string; several: boolean } | null>(null);
  const showOwn = () => {
    const { saved, ...w } = ownWall()!;
    setMine(w);
    return saved;
  };
  // Every edit is made twice: to what is on screen, and to this wall as stored now, so it lands on top of whatever
  // another tab or the settings page changed meanwhile. Nothing is ever saved from what this page read earlier.
  // ponytail: a wall deleted in another tab is not brought back by an edit here; that edit is dropped.
  const edit = (f: (x: Saved) => Saved) => {
    setSaved((x) => x && f(x));
    if (mine && !view) change((s) => (find(s, mine.id) ? update(s, mine.id, f(contents(find(s, mine.id)!))) : s));
  };
  // And when this wall changes elsewhere (another tab, the walls pages), the page shows it.
  useEffect(() => {
    if (!mine || view) return;
    return onWalls(() => {
      const now = ownWall(mine.id);
      if (!now) return;
      const { saved: next, ...w } = now;
      setSaved((x) => (JSON.stringify(x) === JSON.stringify(next) ? x : next));
      if (w.name !== mine.name || w.several !== mine.several) setMine(w);
    });
  }, [mine, view]);
  const viewing = !!view && "ids" in view;
  const leaveView = () => {
    history.pushState(null, "", location.pathname + location.search);
    setView(null);
    setSaved(showOwn());
  };
  // The link for the wall as it is: its catalogue services only. Or the same wall as an <iframe> for another site,
  // pointing at /embed, the one address that may be framed (public/_headers).
  const copyLink = async (asEmbed?: boolean) => {
    if (!saved) return;
    const ids = sources.filter((s) => !saved.custom.includes(s)).map((s) => NUMBER[s.id]);
    const links = shareLinks(encodeWall(ids), location.origin, location.pathname);
    const link = asEmbed ? links.embed : links.view;
    const left = saved.custom.length;
    try {
      await navigator.clipboard.writeText(link);
      toastManager.add({
        title: `${asEmbed ? "Embed code" : "View link"} copied, with ${ids.length} ${ids.length === 1 ? "service" : "services"}`,
        description: left ? `Your ${left} pasted ${left === 1 ? "feed is" : "feeds are"} not in the link.` : "Anyone who opens it sees these services, read-only.",
        type: "success",
      });
    } catch {
      toastManager.add({ title: "The link could not be copied", description: link, type: "error" });
    }
  };

  const toggleWall = () => {
    history.replaceState(null, "", location.pathname + (wall ? "" : "?wall") + location.hash);
    setWall(!wall);
  };
  // The screen's size in wall mode, for the scale (see WALL_BASE) and for whether the desktop layout fits at all.
  const [screen, setScreen] = useState(() => (typeof window === "undefined" ? { w: 0, h: 0 } : { w: innerWidth, h: innerHeight }));
  useEffect(() => {
    if (!wall) return;
    const fit = () => setScreen({ w: innerWidth, h: innerHeight });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [wall]);
  // Wall mode hides the menu. On a touch screen its way out cannot wait in a corner for a pointer, where it would take
  // taps meant for a tile, so touching the wall with two fingers at once shows it for a few seconds instead.
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    if (!wall || embed) return;
    let t: ReturnType<typeof setTimeout>;
    const on = (e: TouchEvent) => e.touches.length === 2 && (setReveal(true), clearTimeout(t), (t = setTimeout(() => setReveal(false), 4000)));
    window.addEventListener("touchstart", on, { passive: true });
    return () => (window.removeEventListener("touchstart", on), clearTimeout(t));
  }, [wall, embed]);
  // A wall screen should not go dark. The browser drops the lock whenever the tab is hidden, so it is asked for again
  // each time the tab is shown. Where there is no Wake Lock API, or it says no (an iframe without permission), nothing happens.
  useEffect(() => {
    if (!wall || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const ask = () =>
      document.visibilityState === "visible" &&
      navigator.wakeLock.request("screen").then((l) => (done ? void l.release() : (lock = l)), () => {});
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, [wall]);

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

  // Each service's last good read of the feed's 30 days, with the snapshot entry it was read against. Kept for the page load.
  const histories = useRef(new Map<string, { key: string; feed: NonNullable<Awaited<ReturnType<typeof loadHistory>>> }>());
  const refresh = useCallback(async (list: Source[]) => {
    // Offline, every read would fail and wipe what the cards show. Keep it, and check again when the connection is back.
    if (!navigator.onLine) return;
    let read = 0;
    setResults((r) => Object.fromEntries(list.map((s) => [s.id, { ...r[s.id], loading: true }])));
    // One request paints every service that has nothing to show yet; each service's own page then replaces it.
    const snap = loadSeeds();
    void snap.then((x) => setFeedAt(x.at ?? null));
    const live = snap.then((x) => x.feeds);
    live.then((m) => setResults((r) => ({ ...r, ...Object.fromEntries(list.filter((s) => m[s.id] && r[s.id]?.loading && !r[s.id].feed).map((s) => [s.id, { feed: m[s.id], partial: true, loading: true }])) })));
    await Promise.all(
      list.map(async (s) => {
        // The feed says what happened; the component summary (where a page publishes one) says which parts are affected now.
        const health = loadHealth(s.url, s.health ? s.page : undefined);
        let asked: ReturnType<typeof loadHistory> | undefined;
        // Every read of the feed is billed: a service's 30 days are read again only when the snapshot's entry for it
        // has changed since the last good read. A failed or refused read is not kept, so it is tried again.
        // ponytail: a kept read skips the file's own freshness check; that only matters if the reader keeps writing
        // current.json for a vendor but stops writing its file.
        const theirs = () =>
          (asked ??= live.then(async (m) => {
            const had = histories.current.get(s.id);
            if (had && !toReread([s.id], m, { [s.id]: had.key }).length) return had.feed;
            const feed = await loadHistory(s.id, m[s.id]);
            if (feed) histories.current.set(s.id, { key: entryKey(m[s.id]), feed });
            else histories.current.delete(s.id);
            return feed;
          }));
        try {
          // A page the catalogue knows refuses browsers is read from the hosted reader when there is one; the relay is for the rest.
          const feed = (s.relay && (await theirs())) || (await loadFeed(s.url, s.relay, feedReader(s.via, s.page)));
          const got = await health;
          read++;
          setResults((r) => ({ ...r, [s.id]: { feed, health: got, loading: false } }));
        } catch (e) {
          // The connection went in the middle of the check: keep what the card had.
          if (!navigator.onLine) return setResults((r) => ({ ...r, [s.id]: { ...r[s.id], loading: false } }));
          // This browser could not read the page. If the hosted reader just did, show its 30 days, or failing that its
          // reading of right now; otherwise say so.
          // ponytail: the reader may link an incident differently, so a service that drops to this mid-incident can
          // notify twice. Key notifications by the reader's ids if that is ever reported.
          const feed = await theirs();
          const seed = (await live)[s.id];
          const got = await health;
          if (feed || seed) read++;
          setResults((r) => ({ ...r, [s.id]: feed ? { feed, health: got, loading: false } : seed ? { feed: seed, partial: true, loading: false } : { error: e instanceof Error ? e.message : "Failed", loading: false } }));
        }
      }),
    );
    const at = new Date();
    setCheckedAt(at);
    if (read) setReadAt(at);
  }, []);

  useEffect(() => {
    if (!sources.length) return;
    refresh(sources);
    const t = setInterval(() => refresh(sources), REFRESH_MS);
    const back = () => refresh(sources);
    window.addEventListener("online", back);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", back);
    };
  }, [sources, refresh]);

  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);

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
        const feed = r.feed && pinFeed(r.feed, r.health, p);
        return [id, { ...r, health, feed, pinned: true }];
      }),
    );
  }, [raw, saved]);

  const loading = sources.some((s) => results[s.id]?.loading !== false);
  const now = checkedAt?.getTime() ?? 0;

  // F, R and W do what the menu does; Escape also leaves wall mode. Not while typing, with a modifier held, or with a dialog or menu open.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (t?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]") || document.querySelector("[role=dialog], [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (k === "f") toggleFull();
      else if (k === "r") refresh(sources);
      else if (!embed && (k === "w" || (k === "escape" && wall))) toggleWall();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toggleWall reads `wall`, which is listed
  }, [refresh, sources, wall, embed]);

  const all = useMemo(
    () => sources.flatMap((source) => (results[source.id]?.feed?.items ?? []).map((item) => ({ source, item }))),
    [sources, results],
  );
  const tick = clock?.getTime() ?? now;
  // Incidents left open for days (see LONG_RUNNING_MS) are kept apart: no red card, not in the header line or the count.
  const { open, long } = openAcross(all, tick);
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

  const toggle = (id: string, on: boolean) => edit((s) => ({ ...s, ids: on ? [...s.ids.filter((x) => x !== id), id] : s.ids.filter((x) => x !== id) }));
  const remove = (s: Source) => {
    edit((x) => ({ ...x, ids: x.ids.filter((i) => i !== s.id), custom: x.custom.filter((c) => c.id !== s.id), pins: { ...x.pins, [s.id]: [] }, order: x.order?.filter((i) => i !== s.id) }));
    setSelected(null);
  };
  // The Add services picker, opened from the header or from an empty wall.
  const [adding, setAdding] = useState(false);
  // Put one service where another is now. The whole wall's order is saved, so nothing else shifts when a service is added later.
  // Before anything is arranged a crowded wall is shown newest-incident-first, so the move starts from what is on screen.
  const place = (id: string, onto: string) => edit((x) => ({ ...x, order: moved(inSlots(sources.map((s) => s.id), ordered.map((s) => s.id)), id, onto) }));
  const addCustom = (s: Source) => edit((x) => ({ ...x, custom: [...x.custom.filter((c) => c.id !== s.id), s] }));

  const away = useMemo(() => (since ? missed(all, since) : []), [all, since]);
  // One line per service with something open: its incident if it has one, else its maintenance. Incidents first, oldest first.
  const rank = (x: (typeof open)[number]) => (x.item.state === "incident" ? 0 : 1);
  const nowRows = Object.values(Object.groupBy(open, (o) => o.source.id))
    .map((g) => ({ ...g!.toSorted((a, b) => rank(a) - rank(b) || a.item.start.getTime() - b.item.start.getTime())[0], n: g!.length }))
    .sort((a, b) => rank(a) - rank(b) || a.item.start.getTime() - b.item.start.getTime());
  const lastEnd = Math.max(0, ...all.filter(({ item }) => item.kind === "incident" && item.state === "ok").map(({ item }) => (item.end ?? item.date).getTime()));
  const quietMs = lastEnd ? (clock?.getTime() ?? now) - lastEnd : undefined;
  const calmFor = quietMs === undefined ? undefined : quietFor(quietMs);
  const rail = useAutoTop(RAIL_RETURN_MS, `${recent.length} ${planned.length} ${away.length} ${allRecent}`);
  // Open incidents get the big cards on top; everything else shares the grid below.
  const hot = sources.filter((s) => down.has(s.id));
  const calm = saved ? sources.filter((s) => !down.has(s.id)) : Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, name: "" }) as Source);
  const fresh = freshness({ online, feed: !!LIVE, at: feedAt, read: readAt?.getTime(), now: tick });

  // Full tiles while they stay readable. Past that, the quietest services shrink to one-line chips so the rest keep their room.
  const [areaRef, area] = useBox();
  const keep = !saved ? calm.length : isWall() ? tilesThatFit(calm.length, area.w, area.h) : Math.min(calm.length, 6);
  const quiet = (s: Source) => (results[s.id]?.feed && currentState(results[s.id].feed!) === "ok" ? 1 : 0);
  const lastAt = (s: Source) => results[s.id]?.feed?.items.find((i) => i.kind === "incident")?.date.getTime() ?? 0;
  // On a crowded wall anything not quiet (maintenance, a failed read) gets a full tile before a quiet service does.
  // Not yet arranged: those first, then the newest incident. Arranged: the same services get the tiles, but they are
  // shown in the person's order. A second sort here could undo a drop and leave the page and React disagreeing about
  // where each tile is, because the drag library has already moved it.
  // A view link: open incidents first (the cards above), then by name, which is the catalogue's order.
  const ordered = keep >= calm.length ? calm : saved?.order || viewing ? fullFirst(calm, keep, quiet) : calm.toSorted((a, b) => quiet(a) - quiet(b) || lastAt(b) - lastAt(a));
  const tiles = ordered.slice(0, keep);
  const chips = ordered.slice(keep);
  const grid = useFitGrid(tiles.length);
  // Scale for wall mode. Never below 1: a small window keeps the normal sizes. Where even then the desktop layout would
  // cut services off, wall mode and embeds use the phone layout, which fits any size, unscaled.
  const scale = Math.max(1, Math.min(screen.w / WALL_BASE.w, screen.h / WALL_BASE.h));
  const compact = phone || (wall && !desktopFits(screen.w / scale, screen.h / scale, calm.length, hot.length));
  const zoom = wall && !compact ? scale : 1;

  // An empty wall has nothing to check: it is never ready, even if it had services a moment ago, and it says so instead.
  // No state signal, no freshness, a grey tab icon, and no side panel waiting to load.
  const empty = !!saved && !sources.length;
  const ready = !empty && saved && checkedAt;
  const unread = sources.filter((s) => results[s.id]?.error).length;
  const summaryState: State = down.size ? "incident" : open.length ? "maintenance" : "ok";
  const summary = empty
    ? viewing
      ? "No services to show"
      : "No services on this wall yet"
    : !ready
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
  const tabState = empty ? "blind" : !ready ? "" : down.size ? `${down.size === 1 ? hot[0].name : `${down.size} services`}: open incident` : unread ? "blind" : "ok";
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
      [...open, ...long].filter((o) => o.item.state === "incident").map((o) => [`${o.source.id}|${o.item.link || o.item.title}`, { name: o.source.name, title: o.item.title, link: o.item.link || o.source.page }]),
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

  if (view && "error" in view)
    return (
      <div className="grid min-h-dvh place-items-center p-8 text-center">
        <div>
          <p className="font-medium">{view.error}</p>
          <p className="mt-1 text-sm text-muted-foreground">{embed ? "Ask whoever shared it for new embed code" : "Ask for a new link, or open your own wall"}</p>
          {!embed && (
            <Button variant="outline" size="sm" className="mt-4" onClick={leaveView}>
              Open your wall
            </Button>
          )}
        </div>
      </div>
    );

  // The app's sidebar (components/app-shell.tsx), except where the wall must look as it always has: wall (TV) mode, an
  // embed, a view link and full screen. Not before the address has been read (saved is set then), so the page's first
  // HTML, which every one of those also gets, has no sidebar either. ponytail: so a normal visit gains the 3rem icon rail
  // just after loading, a small shift; rendering it in that HTML would flash it on TV screens and embeds instead.
  const shell = !!saved && !wall && !embed && !viewing && !fullscreen;
  const page = (
    // Locked to the viewport on desktop so it can sit on a wall screen without scrolling. Below 640px the phone layout fits one screen itself.
    // In wall mode it is locked at every size, and scaled: its height is divided by the scale so it still fills the screen once scaled.
    <div
      className={cn("flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden", wall && "min-h-0 overflow-hidden")}
      style={wall ? { zoom, height: `calc(100dvh / ${zoom})` } : undefined}
    >
      {wall && !embed && (
        // Wall mode hides the menu, so the way out sits in the corner, unseen until a pointer or the keyboard reaches it,
        // or, on a touch screen, two fingers show it. Until then it lets taps through to the tile beneath.
        <Button
          variant="outline"
          size="sm"
          onClick={toggleWall}
          className={cn("fixed top-3 right-3 z-30 opacity-0 transition-opacity duration-150 hover:opacity-100 focus-visible:opacity-100", reveal ? "opacity-100" : "pointer-coarse:not-focus-visible:pointer-events-none")}
        >
          Leave wall mode <Kbd className="h-4 min-w-4 text-[10px]">W</Kbd>
        </Button>
      )}
      {!wall && (
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b px-5 py-2 max-sm:flex-nowrap max-sm:gap-x-2 max-sm:pr-3 max-sm:pl-4">
        {shell && <SidebarTrigger className="-ml-1.5 md:hidden" />}
        {/* On a wall the status line leads; the name only matters while setting it up. */}
        {/* The name once: hidden while an open sidebar shows it at its top (data-brand), kept when the sidebar is collapsed
            to icons, shows an organization instead, or is not there. */}
        {!fullscreen && (
          <>
            <div className="flex items-center gap-2 max-sm:hidden group-has-[[data-state=expanded]_[data-brand]]/sidebar-wrapper:md:hidden">
              <Signal state="ok" className="size-2.5" />
              <span className="text-[17px] font-medium tracking-tight">statuswire</span>
            </div>
            <div className="hidden h-5 w-px bg-border md:block group-has-[[data-state=expanded]_[data-brand]]/sidebar-wrapper:md:hidden" />
          </>
        )}
        <div className="flex min-w-0 items-center gap-2.5 max-md:order-last max-md:w-full max-sm:order-none max-sm:w-auto max-sm:flex-1">
          {/* With several walls, which one this is. Not on a view link, which is someone else's wall. */}
          {mine?.several && !viewing && <span className="shrink-0 text-[15px] text-muted-foreground max-sm:hidden">{mine.name}</span>}
          {ready && (unread && summaryState === "ok" ? <span className="size-2 shrink-0 rounded-full bg-muted-foreground/50" /> : <Signal state={summaryState} live />)}
          <h1 className="truncate text-[15px] font-medium">{phone && ready ? phoneSummary({ total: sources.length, down: down.size, maint: new Set(open.filter((o) => o.item.state === "maintenance" && !down.has(o.source.id)).map((o) => o.source.id)).size, unread }) : summary}</h1>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {clock && <span className="hidden pr-3 font-mono text-sm tabular-nums md:inline">{utcTime(clock)}</span>}
          {/* Freshness, and the refresh button: the wall checks itself, so it speaks only when something is off. Calm, it
              is a quiet "Live" that a phone has no room for; a warning shows at every width. */}
          {!empty && (checkedAt || !online) && clock && <Freshness fresh={fresh} tick={tick} loading={loading} onRefresh={() => !loading && refresh(sources)} />}
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="icon" aria-label="More" />}>
              <EllipsisIcon className="size-4" strokeWidth={1.5} />
            </MenuTrigger>
            <MenuPopup align="end" className="min-w-56">
              {!viewing && (
                <>
                  <MenuItem onClick={() => copyLink()} disabled={!saved}>Get view link</MenuItem>
                  <MenuItem onClick={() => copyLink(true)} disabled={!saved}>Copy embed code</MenuItem>
                  {mine && <MenuItem render={<Link href={`/walls/settings?id=${encodeURIComponent(mine.id)}`} />}>Wall settings</MenuItem>}
                  <MenuItem render={<Link href="/walls" />}>Your walls</MenuItem>
                  <MenuSeparator />
                  <MenuCheckboxItem variant="switch" checked={notify} onCheckedChange={toggleNotify}>
                    Notify me about incidents
                  </MenuCheckboxItem>
                  {!empty && (
                    <MenuCheckboxItem variant="switch" checked={railOpen} onCheckedChange={toggleRail} className="max-lg:hidden">
                      Side panel
                    </MenuCheckboxItem>
                  )}
                  <MenuSeparator />
                </>
              )}
              <MenuGroup>
                <MenuGroupLabel>Theme</MenuGroupLabel>
                <MenuRadioGroup value={theme} onValueChange={setTheme}>
                  <MenuRadioItem value="system">System</MenuRadioItem>
                  <MenuRadioItem value="light">Light</MenuRadioItem>
                  <MenuRadioItem value="dark">Dark</MenuRadioItem>
                </MenuRadioGroup>
              </MenuGroup>
              <MenuSeparator />
              <MenuCheckboxItem variant="switch" checked={wall} onCheckedChange={toggleWall}>
                Wall mode
              </MenuCheckboxItem>
              <MenuItem className="max-lg:hidden" onClick={toggleFull}>
                {fullscreen ? "Exit full screen" : "Full screen"} <MenuShortcut>F</MenuShortcut>
              </MenuItem>
              <MenuItem onClick={() => refresh(sources)} disabled={loading}>
                Check again <MenuShortcut>R</MenuShortcut>
              </MenuItem>
            </MenuPopup>
          </Menu>
          {/* A wall display doesn't need editing controls; leave full screen to add services. */}
          {viewing && !fullscreen && (
            <Button variant="outline" size="sm" onClick={leaveView}>
              Your wall
            </Button>
          )}
          {/* Kept mounted in full screen, without its button, so an empty wall's Add services still opens it there. */}
          {saved && !viewing && <AddDialog open={adding} onOpenChange={setAdding} button={!fullscreen} saved={saved} onToggle={toggle} onAddCustom={addCustom} onRemove={remove} />}
          {/* With the sidebar, the signed-in person is at its foot instead. */}
          {AccountChip && saved && !fullscreen && !shell && (
            <Suspense fallback={null}>
              <AccountChip />
            </Suspense>
          )}
        </div>
      </header>
      )}
      {viewing && !fullscreen && !wall && (
        <p className="border-b px-5 py-1.5 text-xs text-muted-foreground">
          A shared wall, view only. Your own wall is unchanged.
          {"unknown" in view && view.unknown > 0 && ` ${view.unknown} ${view.unknown === 1 ? "service in this link is" : "services in this link are"} not known to this version.`}
        </p>
      )}

      {compact && sources.length > 0 ? (
        <PhoneWall sources={sources} results={results} hot={hot} tick={tick} onOpen={setSelected} fit={wall} />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 flex-1 flex-col lg:min-w-0">
          <main className="flex min-h-0 flex-1 flex-col">
            {empty ? (
              <WallEmpty mode={viewing ? "link" : wall ? "tv" : "own"} onAdd={() => setAdding(true)} />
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
                      <Tile key={s.id} source={s} result={results[s.id]} tick={tick} box={grid.box} index={i} movable={!!saved && !fullscreen && !viewing && !wall} onOpen={() => setSelected(s)} />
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
          {ready && sources.length > 0 && !wall && (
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
          className={cn("h-auto! w-3.5 shrink-0 self-stretch rounded-none border-0 border-l p-0 text-muted-foreground/60 hover:text-foreground max-lg:hidden", (wall || empty) && "hidden")}
        >
          {railOpen ? <ChevronRightIcon className="size-3" strokeWidth={1.5} /> : <ChevronLeftIcon className="size-3" strokeWidth={1.5} />}
        </Button>
        <aside className={cn("flex shrink-0 flex-col border-t bg-background lg:w-[340px] lg:border-t-0 lg:border-l", !railOpen && "lg:hidden", (wall || empty) && "hidden")}>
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
                    <BigLine n={calmFor?.[0]} unit={calmFor ? `${calmFor[1]} ${unread ? "since the last incident we could see" : "all clear"}` : unread ? "Nothing open that we could see" : "All clear"} />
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

                {/* Incidents the vendor has left open for days: listed, quietly, but not counted above. */}
                {long.length > 0 && (
                  <RailSection>
                    <RailHead n={long.length}>Long-running</RailHead>
                    <ul>
                      {long.map(({ source, item }) => (
                        <li key={source.id + item.link + item.date.getTime()}>
                          <button type="button" onClick={() => setSelected(source)} className={cn(RAIL_ROW, "flex w-full items-center gap-2.5 text-left text-[13px] text-muted-foreground")}>
                            <Signal state="incident" className="size-1.5" />
                            <span className="shrink-0 text-secondary-foreground">{source.name}</span>
                            <span className="truncate">{item.phase || item.title}</span>
                            <span className="ml-auto shrink-0 font-mono text-xs tabular-nums">{Math.floor((tick - item.start.getTime()) / DAY_MS)}d</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </RailSection>
                )}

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
      )}

      <DetailDialog
        source={selected}
        result={selected ? raw[selected.id] : undefined}
        pins={(selected && saved?.pins?.[selected.id]) || []}
        onPins={viewing || wall ? undefined : (next) => selected && edit((x) => ({ ...x, pins: { ...x.pins, [selected.id]: next } }))}
        now={now}
        onClose={() => setSelected(null)}
        onRemove={viewing || wall ? undefined : remove}
        // For keyboards and phones, and for chips, which cannot be dragged: step a service one place along the wall.
        // Steps among the tiles and chips as shown. A service with an open incident sits in its own card above, out of the order.
        onMove={fullscreen || viewing || wall || !selected || !ordered.includes(selected) ? undefined : (by) => {
          const to = ordered[ordered.indexOf(selected) + by];
          if (to) place(selected.id, to.id);
        }}
        place={selected ? [ordered.indexOf(selected), ordered.length] : [0, 0]}
      />
    </div>
  );
  return (
    <AppShell here="wall" off={!shell}>
      {page}
    </AppShell>
  );
}

// ---------- freshness ----------

// Seconds under a minute, then the wall's usual lengths: "40s", "7m", "1h 5m".
const age = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.floor(ms / 1000))}s` : dur(ms));

function Freshness({ fresh, tick, loading, onRefresh }: { fresh: ReturnType<typeof freshness>; tick: number; loading: boolean; onRefresh: () => void }) {
  const warn = fresh.kind !== "live";
  const label =
    fresh.kind === "live"
      ? "Live"
      : fresh.kind === "delayed"
        ? `Feed delayed ${age(tick - fresh.at)}`
        : fresh.kind === "unreachable"
          ? "Feed unreachable"
          : fresh.read
            ? `Offline, showing ${utcTime(new Date(fresh.read))}`
            : "Offline";
  return (
    <Hint
      render={
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${label}. Refresh now`}
          onClick={onRefresh}
          className={cn("gap-2 font-mono text-xs font-normal tabular-nums", warn ? "text-sig-warn" : "text-muted-foreground max-md:hidden")}
        >
          {/* A check under way dims the dot and nothing else, so the header does not move. */}
          <span className={cn("size-1.5 shrink-0 rounded-full transition-opacity duration-150", warn ? "bg-sig-warn" : "bg-sig-ok", loading && "opacity-40")} />
          {label}
        </Button>
      }
    >
      {fresh.kind === "offline" ? (
        <>
          <p className="text-[13px] font-medium">This browser is offline</p>
          <p className="text-secondary-foreground">
            {fresh.read ? `The cards show what was read at ${utcTime(new Date(fresh.read))}. ` : ""}The wall checks again when the connection is back
          </p>
        </>
      ) : (
        <>
          <p className="text-[13px] font-medium">
            {fresh.kind === "unreachable"
              ? "The feed service could not be reached"
              : fresh.kind === "live" && fresh.at === undefined
                ? fresh.read
                  ? `Read ${age(tick - fresh.read)} ago`
                  : "Nothing read yet"
                : `Feed updated ${age(tick - fresh.at!)} ago`}
          </p>
          <p className="text-secondary-foreground">
            {fresh.kind === "live" ? (fresh.at === undefined ? "Each service is read from its own page every 2 minutes" : "Each service is read every 1 to 4 minutes") : "Reading each service’s own page instead"}
          </p>
        </>
      )}
      <Button variant="outline" size="xs" className="mt-1 self-start" onClick={onRefresh} disabled={loading || fresh.kind === "offline"}>
        {loading ? "Checking" : "Refresh now"}
        <Kbd className="h-4 min-w-4 text-[10px]">R</Kbd>
      </Button>
    </Hint>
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
  onPins?: (next: string[]) => void;
  now: number;
  onClose: () => void;
  onRemove?: (s: Source) => void;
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
                        {/* Three columns are too narrow on a phone to cut the words short, so there they wrap. */}
                        <dt className="text-xs text-muted-foreground sm:truncate">{k}</dt>
                        <dd className="mt-0.5 font-mono text-sm tabular-nums sm:truncate">{v}</dd>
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
                {health && onPins && <TabsTab value="parts">Parts you use{pins.length > 0 && <Count n={pins.length} />}</TabsTab>}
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

            {health && onPins && (
              <TabsPanel value="parts" className={panel}>
                <PartPicker health={health} pins={pins} hidden={hidden} onChange={onPins} />
              </TabsPanel>
            )}

            <TabsPanel value="history" className={panel}>
              {past.length ? <EventList items={past} source={source} /> : <p className="text-sm text-muted-foreground">No events in this feed</p>}
            </TabsPanel>

            <DialogFooter className="px-5 py-3">
              {onRemove && (
                <Button variant="ghost" size="sm" className="sm:mr-auto" onClick={() => onRemove(source)}>
                  <XIcon className="size-3.5" strokeWidth={1.5} /> Remove from wall
                </Button>
              )}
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
              {hasBadge(source) && (
                <Button variant="ghost" size="sm" onClick={() => copyBadge(source)}>
                  Copy badge
                </Button>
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

const CATEGORIES = [...new Set(POPULAR.map((p) => p.category))].sort((a, b) => a.localeCompare(b));

function AddDialog({
  open,
  onOpenChange,
  button,
  saved,
  onToggle,
  onAddCustom,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  button: boolean;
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
        // On a phone the row is 32px tall; an invisible margin brings the tap area to 40px, as Button does for touch.
        "relative flex h-8 shrink-0 items-center justify-between gap-3 rounded-lg px-2.5 text-left text-[13px] whitespace-nowrap transition-colors duration-150 hover:bg-foreground/[0.05] max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-1",
        view === label && !needle ? "bg-foreground/[0.07] text-foreground" : "text-secondary-foreground",
      )}
    >
      {label}
      {n !== undefined && <span className="font-mono text-xs text-muted-foreground tabular-nums">{n}</span>}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A quiet icon beside the menu. On an empty wall the empty state carries the loud one. */}
      {button && (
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
