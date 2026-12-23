"use client";

// The vendor map: every catalogue vendor that lists another as a provider, from the vendors' own published lists or their
// own words about hosting, as one island per sector. Hover a vendor to light up what it lists and who lists it; click for
// each link's words, page and date, and for its web: its providers, theirs, and so on (or who lists it, and them). Click an island for which sectors it depends on, and which on it.
// Reads: with NEXT_PUBLIC_FEEDS_URL set, the feed service's /v1/graph.json once, and the same current.json the wall
// reads, to colour vendors with an open incident or maintenance. Stores nothing. Sends nothing else.
import { ArrowLeftIcon, MinusIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo, utcTime } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { around, between, type Edge, type Laid, lay, type Node, OTHER, route, routes, type Way, weave, type Web } from "@/lib/graph";
import { LIVE, loadGraph, loadSeeds } from "@/lib/live";
import { currentState, type State } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { currentWall, onWalls, wallsSnapshot, type Walls } from "@/lib/walls";

const BY_ID = new Map(POPULAR.map((p) => [p.id, p]));
const source = (id: string): Source => BY_ID.get(id) ?? ({ id, name: id, url: "", page: "", category: "" } as Source);
const LABELS = 24; // the most-listed vendors keep their names on the map at any zoom

type View = { x: number; y: number; k: number };
type Pick = (vendor: number | null, sector?: number | null) => void; // one or the other, or neither

export function VendorMap() {
  const [graph, setGraph] = useState<Laid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, State>>({});
  const [readAt, setReadAt] = useState<number | null>(null); // when the feed service wrote the states; null when unread
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [sector, setSector] = useState<number | null>(null);
  const [webOf, setWebOf] = useState<{ centre: number; way: Way } | null>(null); // whose web is shown, if any
  const woven = useMemo(() => (graph && webOf ? weave(graph, webOf.centre, webOf.way) : null), [graph, webOf]);
  const pick: Pick = (vendor, sector = null) => {
    setPicked(vendor);
    setSector(sector);
    setHover(null);
    // A sector, or a vendor outside the web, is on the map of sectors.
    if (sector !== null || (vendor !== null && !woven?.web.level.has(vendor))) setWebOf(null);
  };
  const [query, setQuery] = useState("");
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => null);
  const mine = useMemo(() => new Set(raw ? (currentWall(JSON.parse(raw) as Walls)?.ids ?? []) : []), [raw]);

  useEffect(() => {
    if (!LIVE) return;
    loadGraph()
      .then((g) => setGraph(lay(g, (id) => source(id).category)))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    void loadSeeds().then(({ feeds, at }) => {
      setStates(Object.fromEntries(Object.entries(feeds).map(([id, f]) => [id, currentState(f)])));
      setReadAt(at ?? null);
    });
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!graph || !q) return [];
    return graph.nodes
      .map((n, i) => ({ n, i, name: source(n.id).name }))
      .filter((x) => x.name.toLowerCase().includes(q) || x.n.id.includes(q))
      .sort((a, b) => b.n.usedBy.length - a.n.usedBy.length)
      .slice(0, 8);
  }, [graph, query]);
  const q = query.trim().toLowerCase();
  const sectorMatches = graph && q ? graph.sectors.map((s, i) => ({ s, i })).filter(({ s }) => s.name.toLowerCase().includes(q)) : [];

  if (!LIVE)
    return (
      <Notice title="No feed service on this copy">
        {process.env.NEXT_PUBLIC_NO_RELAY
          ? "The map is drawn from the feed service’s vendor graph. A copy built with NEXT_PUBLIC_FEEDS_URL shows it here."
          : "The map is drawn from the feed service’s vendor graph. A copy started with FEEDS_URL shows it here."}
      </Notice>
    );
  if (error) return <Notice title="The vendor graph could not be loaded">{error}</Notice>;
  if (!graph)
    return (
      <div className="p-5">
        <Skeleton className="h-[70svh] w-full" />
      </div>
    );

  const focus = picked ?? hover;
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="relative min-h-[60svh] flex-1 lg:min-h-0">
        <Canvas graph={woven ?? graph} web={woven?.web} states={states} mine={mine} focus={focus} picked={picked} sector={sector} onHover={setHover} onPick={pick} />
        <div className="absolute top-3 left-3 z-10 w-72 max-w-[calc(100%-1.5rem)]">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute z-10 top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Find a vendor or sector" placeholder="Find a vendor or sector" value={query} onChange={(e) => setQuery(e.target.value)} className="bg-background/90 pl-8 backdrop-blur" />
          </div>
          {matches.length + sectorMatches.length > 0 && (
            <ul className="mt-1 overflow-hidden rounded-md border bg-popover shadow-lg">
              {sectorMatches.map(({ s, i }) => (
                <li key={s.name}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      pick(null, i);
                      setQuery("");
                    }}
                  >
                    <span className="flex-1 truncate font-medium">{s.name}</span>
                    <span className="text-xs text-muted-foreground">sector, {s.vendors.length} vendors</span>
                  </button>
                </li>
              ))}
              {matches.map(({ n, i, name }) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      pick(i);
                      setQuery("");
                    }}
                  >
                    <Logo source={source(n.id)} small />
                    <span className="flex-1 truncate">{name}</span>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">{n.usedBy.length || ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {woven && (
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setWebOf(null)}>
              <ArrowLeftIcon />
              All sectors
            </Button>
          )}
        </div>
        <Legend web={woven ? `${source(graph.nodes[woven.web.centre].id).name}: ${woven.web.way === "uses" ? "its providers, then the providers they list, up to three steps out." : "who lists it as a provider, then who lists them, up to three steps out."}` : null} vendors={graph.nodes.length} links={graph.edges.length} mine={graph.nodes.some((n) => mine.has(n.id))} readAt={readAt} />
      </div>
      {picked !== null && <Detail key={picked} graph={graph} web={woven?.web} onWeb={(way) => setWebOf({ centre: picked, way })} i={picked} states={states} mine={mine} onPick={pick} />}
      {sector !== null && <SectorDetail key={sector} graph={graph} s={sector} states={states} onPick={pick} />}
    </div>
  );
}

// ---------- the drawing ----------

function Canvas({ graph, web, states, mine, focus, picked, sector, onHover, onPick }: { graph: Laid; states: Record<string, State>; mine: Set<string>; focus: number | null; picked: number | null; sector: number | null; web?: Web; onHover: (i: number | null) => void; onPick: Pick }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const moved = useRef(false); // once dragged or zoomed, a resize no longer refits the view
  const draw = useRef<() => void>(() => {});
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  // What to draw with, kept current for the listeners without setting them up again.
  const latest = useRef({ states, mine, focus, picked, sector });
  latest.current = { states, mine, focus, picked, sector };

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const { nodes, edges, sectors } = graph; // nodes: the most listed first

    const shown = web ? [...web.level.keys()].sort((a, b) => a - b) : [...nodes.keys()];
    const edge = web ? [{ x: 0, y: 0, r: (web.rings.at(-1)?.r ?? 0) + 40 }] : sectors;
    const fit = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const x0 = Math.min(...edge.map((s) => s.x - s.r)), x1 = Math.max(...edge.map((s) => s.x + s.r));
      const y0 = Math.min(...edge.map((s) => s.y - s.r)), y1 = Math.max(...edge.map((s) => s.y + s.r));
      const k = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.9;
      view.current = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
    };

    draw.current = () => {
      const { states, mine, focus, picked, sector } = latest.current;
      const css = getComputedStyle(canvas);
      const color = (v: string) => css.getPropertyValue(v).trim();
      const [fg, muted, down, maint, line, back] = [color("--foreground"), color("--muted-foreground"), color("--sig-down"), color("--sig-maint"), color("--border"), color("--background")];
      const dpr = devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(h * dpr)];
      const { x: ox, y: oy, k } = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // What to light up: in a web, every shortest route from its centre; else all that is one link away.
      const near = focus === null || focus === web?.centre ? null : web ? routes(web, focus) : around(nodes, focus);
      const flows = near || sector === null ? null : between(graph, sector);
      const linked = flows && new Set([sector, ...flows.uses.map(([s]) => s), ...flows.usedBy.map(([s]) => s)]);
      const px = (n: { x: number }) => ox + n.x * k, py = (n: { y: number }) => oy + n.y * k;

      // Islands: one a sector.
      sectors.forEach((s, i) => {
        ctx.beginPath();
        ctx.arc(px(s), py(s), s.r * k, 0, Math.PI * 2);
        ctx.fillStyle = fg;
        ctx.globalAlpha = i === sector ? 0.08 : 0.035;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = i === sector ? fg : line;
        ctx.lineWidth = i === sector ? 1.5 : 1;
        ctx.stroke();
      });

      // A web's rings, one a step.
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      for (const ring of web?.rings ?? []) {
        ctx.beginPath();
        ctx.arc(ox, oy, ring.r * k, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Links: nearly all cross between islands, so they are barely there until a vendor or a sector is looked at.
      const lines = (which: Edge[]) => {
        ctx.beginPath();
        for (const e of which) {
          ctx.moveTo(px(nodes[e.from]), py(nodes[e.from]));
          ctx.lineTo(px(nodes[e.to]), py(nodes[e.to]));
        }
        ctx.stroke();
      };
      ctx.lineWidth = 1;
      ctx.strokeStyle = web ? muted : line;
      ctx.globalAlpha = near || flows ? 0.12 : web ? 0.5 : 0.35;
      lines(edges);
      ctx.globalAlpha = 1;
      if (near) {
        ctx.strokeStyle = web ? fg : muted;
        ctx.globalAlpha = 0.7;
        lines(edges.filter((e) => (web ? near.has(e.from) && near.has(e.to) : e.from === focus || e.to === focus)));
        ctx.globalAlpha = 1;
      }
      // A sector's links, one line to each other sector, wider for more links.
      if (flows) {
        const total = new Map<number, number>();
        for (const [s, n] of [...flows.uses, ...flows.usedBy]) total.set(s, (total.get(s) ?? 0) + n);
        ctx.strokeStyle = muted;
        ctx.lineCap = "round";
        ctx.globalAlpha = 0.45;
        for (const [s, n] of total) {
          ctx.lineWidth = Math.max(1, Math.sqrt(n) * 1.6 * k);
          ctx.beginPath();
          ctx.moveTo(px(sectors[sector!]), py(sectors[sector!]));
          ctx.lineTo(px(sectors[s]), py(sectors[s]));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Vendors: grey; red with an open incident and blue in maintenance (colour only means state, as on the wall).
      // Those on your wall are drawn in full and ringed.
      for (const i of shown) {
        const n = nodes[i];
        const s = states[n.id];
        const dim = near ? !near.has(i) : linked && !linked.has(n.sector);
        const r = Math.max(n.r * k, 1.2);
        ctx.globalAlpha = dim ? 0.2 : 1;
        ctx.fillStyle = s === "incident" ? down : s === "maintenance" ? maint : mine.has(n.id) ? fg : muted;
        ctx.beginPath();
        ctx.arc(px(n), py(n), r, 0, Math.PI * 2);
        ctx.fill();
        if (mine.has(n.id) || i === picked) {
          ctx.strokeStyle = fg;
          ctx.lineWidth = i === picked ? 2 : 1;
          ctx.beginPath();
          ctx.arc(px(n), py(n), r + 2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // Names. One that would sit on a name already drawn is left out: sectors first, then the focused vendor, then the
      // most listed. Zooming in brings out more.
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.strokeStyle = back;
      const taken: [number, number, number][] = [];
      const write = (label: string, x: number, y: number, fill: string) => {
        const half = ctx.measureText(label).width / 2 + 3;
        if (taken.some(([tx, ty, th]) => Math.abs(tx - x) < th + half && Math.abs(ty - y) < 13)) return;
        taken.push([x, y, half]);
        ctx.lineWidth = 3;
        ctx.strokeText(label, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(label, x, y);
      };
      ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
      for (const s of sectors) write(s.name, px(s), py(s) - s.r * k - 7, fg);
      ctx.font = "500 11px ui-sans-serif, system-ui, sans-serif";
      if (web) shown.sort((a, b) => web.level.get(a)! - web.level.get(b)! || a - b); // the nearest first
      for (const i of focus === null ? shown : [focus, ...shown]) {
        const n = nodes[i];
        if (near ? near.has(i) : web || i < LABELS || mine.has(n.id) || n.r * k > 9) write(source(n.id).name, px(n), py(n) + n.r * k + 3, fg);
      }
    };

    moved.current = false;
    const resize = new ResizeObserver(() => {
      if (!moved.current) fit();
      draw.current();
    });
    resize.observe(canvas); // it calls back once at the start, which draws the first view
    const theme = new MutationObserver(() => draw.current()); // the theme is a class on <html>
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => {
      resize.disconnect();
      theme.disconnect();
    };
  }, [graph, web]);

  useEffect(() => draw.current(), [states, mine, focus, picked, sector]);

  // What was picked by name may be off the map, or under the panel that just opened: bring it to the middle.
  useEffect(() => {
    const to = picked !== null ? graph.nodes[picked] : sector !== null ? graph.sectors[sector] : null;
    if (!to) return;
    const { clientWidth: w, clientHeight: h } = ref.current!;
    const { x, y, k } = view.current;
    const [px, py] = [x + to.x * k, y + to.y * k];
    if (px > 40 && px < w - 40 && py > 40 && py < h - 40) return;
    view.current = { k, x: w / 2 - to.x * k, y: h / 2 - to.y * k };
    draw.current();
  }, [graph, picked, sector]);

  // The vendor under the pointer, if any, and the sector whose island it is on.
  const hit = (cx: number, cy: number): [number | null, number | null] => {
    const { x, y, k } = view.current;
    let best: number | null = null, bestD = Infinity;
    graph.nodes.forEach((n, i) => {
      if (web && !web.level.has(i)) return;
      const d = Math.hypot(x + n.x * k - cx, y + n.y * k - cy) - n.r * k;
      if (d < 3 && d < bestD) [best, bestD] = [i, d];
    });
    const s = graph.sectors.findIndex((s) => Math.hypot(x + s.x * k - cx, y + s.y * k - cy) < s.r * k);
    return [best, s < 0 ? null : s];
  };
  const at = (e: React.PointerEvent | React.WheelEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const zoomAt = (cx: number, cy: number, by: number) => {
    const { x, y, k } = view.current;
    const nk = Math.min(Math.max(k * by, 0.1), 20);
    moved.current = true;
    view.current = { k: nk, x: cx - ((cx - x) * nk) / k, y: cy - ((cy - y) * nk) / k };
    draw.current();
  };
  // The buttons zoom around what is picked, so it stays in view, else the middle.
  const zoomMiddle = (by: number) => {
    const { x, y, k } = view.current;
    const to = picked !== null ? graph.nodes[picked] : sector !== null ? graph.sectors[sector] : null;
    if (to) zoomAt(x + to.x * k, y + to.y * k, by);
    else zoomAt(ref.current!.clientWidth / 2, ref.current!.clientHeight / 2, by);
  };

  return (
    <>
      <canvas
        ref={ref}
        aria-label={`Map of ${graph.nodes.length} vendors in ${graph.sectors.length} sectors, and the providers they list`}
        role="img"
        className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing"
        onPointerDown={(e) => {
          ref.current!.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return onHover(hit(...at(e))[0]);
          const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = moved.current = true;
          if (!d.moved) return;
          view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy };
          [d.x, d.y] = [e.clientX, e.clientY];
          draw.current();
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) return;
          const [vendor, sector] = hit(...at(e));
          onPick(vendor, vendor === null ? sector : null);
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => onHover(null)}
        onWheel={(e) => zoomAt(...at(e), Math.exp(-e.deltaY * 0.0015))}
      />
      {/* ponytail: buttons rather than pinch on a phone; two-pointer pinch if people reach for it */}
      <div className="absolute top-3 right-3 flex flex-col gap-1 max-sm:top-14">
        <Button variant="outline" size="icon-sm" aria-label="Zoom in" onClick={() => zoomMiddle(1.5)}>
          <PlusIcon />
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Zoom out" onClick={() => zoomMiddle(1 / 1.5)}>
          <MinusIcon />
        </Button>
      </div>
    </>
  );
}

function Legend({ web, vendors, links, mine, readAt }: { web: string | null; vendors: number; links: number; mine: boolean; readAt: number | null }) {
  const dot = (c: string) => <span className={cn("inline-block size-2 rounded-full", c)} />;
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground backdrop-blur">
      <span>
        {web ?? `${vendors} vendors, ${links} links. A link: one vendor lists the other as a provider. Grouped by sector.`} Bigger: listed by more.
      </span>
      {readAt === null ? (
        <span>Current incidents could not be read.</span>
      ) : (
        <>
          <span className="flex items-center gap-1">{dot("bg-sig-down")} open incident</span>
          <span className="flex items-center gap-1">{dot("bg-sig-maint")} maintenance</span>
          <span>as of {utcTime(new Date(readAt))}</span>
        </>
      )}
      {mine && <span className="flex items-center gap-1">{dot("bg-foreground ring-1 ring-foreground ring-offset-1 ring-offset-background")} on your wall</span>}
    </div>
  );
}

// ---------- one vendor, with its evidence ----------

function Detail({ graph, web, i, states, mine, onPick, onWeb }: { graph: Laid; web?: Web; onWeb: (way: Way) => void; i: number; states: Record<string, State>; mine: Set<string>; onPick: Pick }) {
  const n = graph.nodes[i];
  const s = source(n.id);
  const uses = graph.edges.filter((e) => e.from === i);
  const usedBy = graph.edges.filter((e) => e.to === i).sort((a, b) => graph.nodes[b.from].usedBy.length - graph.nodes[a.from].usedBy.length);
  const state = states[n.id];
  return (
    <aside className="flex h-[60svh] min-h-0 w-full flex-col border-t bg-background lg:h-auto lg:w-96 lg:border-t-0 lg:border-l">
      <div className="flex items-center gap-2.5 border-b p-4">
        <Logo source={s} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-medium tracking-tight">{s.name}</p>
          <p className="text-xs text-muted-foreground">
            {s.category || "Catalogue vendor"}
            {mine.has(n.id) && " · on your wall"}
          </p>
        </div>
        {state && state !== "ok" && <Badge variant={state === "incident" ? "error" : "info"}>{state === "incident" ? "Open incident" : "Maintenance"}</Badge>}
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => onPick(null)}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea overscrollContain className="flex-1">
        <div className="space-y-5 p-4">
          {web && web.centre !== i && <Route graph={graph} web={web} i={i} onPick={onPick} />}
          <section>
            <h2 className="mb-2 text-sm font-medium">See its web</h2>
            <div className="flex gap-2">
              {(["uses", "usedBy"] as const).map((way) => (
                <Button key={way} variant={web?.centre === i && web.way === way ? "default" : "outline"} size="sm" aria-pressed={web?.centre === i && web.way === way} disabled={!n[way].length} onClick={() => onWeb(way)}>
                  {way === "uses" ? "Its providers" : "Who lists it"}
                </Button>
              ))}
            </div>
          </section>
          {web?.centre === i && <Reach graph={graph} web={web} states={states} onPick={onPick} />}
          <Links title={uses.length ? `Lists ${uses.length} ${uses.length === 1 ? "provider" : "providers"}` : "No providers found in the pages read for it"} edges={uses} other={(e) => graph.nodes[e.to]} onPick={(e) => onPick(e.to)} />
          <Links title={usedBy.length ? `Listed as a provider by ${usedBy.length}` : "No list read so far names it"} edges={usedBy} other={(e) => graph.nodes[e.from]} onPick={(e) => onPick(e.from)} />
          <p className="border-t pt-3 text-[11px] text-muted-foreground">
            Each link is a vendor&apos;s own list of providers (subprocessors) or its own words about hosting, as statuswire last read them. It says the
            vendor lists the provider, not for which product or region, and not that statuswire checked it.
          </p>
        </div>
      </ScrollArea>
    </aside>
  );
}

const steps = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`;

// How far a web goes, and what in it has an open incident now.
function Reach({ graph, web, states, onPick }: { graph: Laid; web: Web; states: Record<string, State>; onPick: Pick }) {
  const down = web.rings.flatMap((r) => r.vendors).filter((v) => states[graph.nodes[v].id] === "incident");
  return (
    <section className="space-y-3 text-xs">
      <ul className="space-y-1 text-muted-foreground">
        {web.rings.map((r, j) => (
          <li key={j} className="flex justify-between">
            <span>{steps(j + 1)} away</span>
            <span className="text-foreground tabular-nums">
              {r.vendors.length} {r.vendors.length === 1 ? "vendor" : "vendors"}
            </span>
          </li>
        ))}
      </ul>
      {down.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-medium">{down.length} in this web with an open incident</h2>
          <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
            {down.map((v) => (
              <li key={v}>
                <button type="button" className="flex items-center gap-1.5 hover:underline" onClick={() => onPick(v)}>
                  <Logo source={source(graph.nodes[v].id)} small />
                  {source(graph.nodes[v].id).name}
                  <span className="text-muted-foreground">{steps(web.level.get(v)!)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">A route shows who lists whom. It does not show that an incident at one end reaches the other.</p>
    </section>
  );
}

// One shortest route between a web's centre and a vendor in it, with the words for every step.
function Route({ graph, web, i, onPick }: { graph: Laid; web: Web; i: number; onPick: Pick }) {
  const path = route(web, i);
  if (web.way === "usedBy") path.reverse(); // always read from the one that lists to the one it lists
  const name = (v: number) => source(graph.nodes[v].id).name;
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium">
        {name(path[0])} to {name(path.at(-1)!)}, {steps(path.length - 1)}
      </h2>
      <ol className="space-y-2.5 text-xs">
        {path.slice(1).map((to, j) => {
          const { link } = graph.edges.find((e) => e.from === path[j] && e.to === to)!;
          return (
            <li key={to} className="flex flex-col border-l-2 pl-2.5">
              <span>
                <button type="button" className="font-medium hover:underline" onClick={() => onPick(path[j])}>
                  {name(path[j])}
                </button>{" "}
                <span className="text-muted-foreground">lists</span>{" "}
                <button type="button" className="font-medium hover:underline" onClick={() => onPick(to)}>
                  {name(to)}
                </button>
              </span>
              <span className="line-clamp-2 text-muted-foreground">&ldquo;{link.says}&rdquo;</span>
              <a href={link.url} target="_blank" rel="noreferrer" className="w-fit text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
                {link.source === "list" ? "Provider list" : "Its own words"}, read {link.checked}
              </a>
            </li>
          );
        })}
      </ol>
      {(web.before.get(i)?.length ?? 0) > 1 && <p className="mt-2 text-[11px] text-muted-foreground">One of several routes this short; the map lights them all.</p>}
    </section>
  );
}

// ---------- one sector ----------

function SectorDetail({ graph, s, states, onPick }: { graph: Laid; s: number; states: Record<string, State>; onPick: Pick }) {
  const { name, vendors } = graph.sectors[s];
  const { uses, usedBy, inside } = between(graph, s);
  const down = vendors.filter((i) => states[graph.nodes[i].id] === "incident");
  const count = (n: number) => `${n} ${n === 1 ? "link" : "links"}`;
  const list = (title: string, rows: [number, number][]) => (
    <section>
      <h2 className="mb-2 text-sm font-medium">{title}</h2>
      <ul className="flex flex-col gap-1.5 text-xs">
        {rows.map(([o, n]) => (
          <li key={o} className="relative flex justify-between px-1.5 py-1">
            <span className="absolute inset-y-0 left-0 rounded-sm bg-foreground/8" style={{ width: `${(100 * n) / rows[0][1]}%` }} />
            <button type="button" className="relative font-medium hover:underline" onClick={() => onPick(null, o)}>
              {graph.sectors[o].name}
            </button>
            <span className="relative text-muted-foreground tabular-nums">{count(n)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
  const chips = (title: string, ids: number[]) => (
    <section>
      <h2 className="mb-2 text-sm font-medium">{title}</h2>
      <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
        {ids.map((i) => (
          <li key={i}>
            <button type="button" className="flex items-center gap-1.5 hover:underline" onClick={() => onPick(i)}>
              <Logo source={source(graph.nodes[i].id)} small />
              {source(graph.nodes[i].id).name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <aside className="flex h-[60svh] min-h-0 w-full flex-col border-t bg-background lg:h-auto lg:w-96 lg:border-t-0 lg:border-l">
      <div className="flex items-center gap-2.5 border-b p-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-medium tracking-tight">{name}</p>
          <p className="text-xs text-muted-foreground">
            Sector, {vendors.length} vendors on the map{name === OTHER && ", from sectors too small for their own island"}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => onPick(null)}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea overscrollContain className="flex-1">
        <div className="space-y-5 p-4">
          {down.length > 0 && chips(`${down.length} with an open incident`, down)}
          {uses.length > 0 && list("Its vendors list providers in", uses)}
          {usedBy.length > 0 && list("Listed as providers by vendors in", usedBy)}
          {chips("Most listed", vendors.slice(0, 10))}
          <p className="border-t pt-3 text-[11px] text-muted-foreground">
            {count(inside)} stay within {name}. A link is one vendor listing another as a provider, from its own pages. The sector is the
            catalogue&apos;s, one a vendor, so a company that does several things is counted in one.
          </p>
        </div>
      </ScrollArea>
    </aside>
  );
}

const SHOWN = 40;
function Links({ title, edges, other, onPick }: { title: string; edges: Edge[]; other: (e: Edge) => Node; onPick: (e: Edge) => void }) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium">{title}</h2>
      <ul className="flex flex-col gap-2.5">
        {(all ? edges : edges.slice(0, SHOWN)).map((e) => {
          const o = source(other(e).id);
          return (
            <li key={`${e.from}-${e.to}`} className="flex items-start gap-2 text-xs">
              <span className="mt-px">
                <Logo source={o} small />
              </span>
              <span className="flex min-w-0 flex-col">
                <button type="button" className="w-fit text-left font-medium text-foreground hover:underline" onClick={() => onPick(e)}>
                  {o.name}
                </button>
                <span className="line-clamp-2 text-muted-foreground">&ldquo;{e.link.says}&rdquo;</span>
                <a href={e.link.url} target="_blank" rel="noreferrer" className="w-fit text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
                  {e.link.source === "list" ? "Provider list" : "Its own words"}, read {e.link.checked}
                </a>
              </span>
            </li>
          );
        })}
      </ul>
      {edges.length > SHOWN && !all && (
        <Button variant="ghost" size="xs" className="mt-2 -ml-2 text-muted-foreground" onClick={() => setAll(true)}>
          Show all {edges.length}
        </Button>
      )}
    </section>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
