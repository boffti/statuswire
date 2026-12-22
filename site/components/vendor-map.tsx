"use client";

// "Your vendors have vendors": every vendor in the catalogue that lists another as a provider, one island per sector,
// from the feed's /v1/graph.json (lib/graph.ts lays it out, as for the app's map). One vendor is always selected and its
// links lit, with the vendors' own words for them beside the map. On a phone only the selected vendor and its links are
// drawn. A link says that one vendor lists the other, never that an outage at one reaches the other.
// Reads: graph.json, once, when the section comes near. If that fails the section is not there at all.
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from "@/components/ui/combobox";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Logo } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { around, type Laid, lay } from "@/lib/graph";
import { type Link, loadGraph } from "@/lib/live";
import { cn } from "@/lib/utils";
import type { Now, Snapshot } from "~/lib/feed";

const BY_ID = new Map(POPULAR.map((s) => [s.id, s]));
const source = (id: string): Source => BY_ID.get(id) ?? { id, name: id, url: "", page: "", category: "" };
const PICKS = ["cloudflare", "aws", "openai", "stripe", "twilio", "slack"];

type Side = "usedBy" | "uses"; // the vendors that list it, or the ones it lists
type Look = "incident" | "maintenance" | "ok" | "unread";
const lookOf = (n?: Now): Look => (!n || n.unread ? "unread" : n.state);
const INK: Record<Look, string> = { incident: "text-sig-down", maintenance: "text-sig-maint", ok: "", unread: "" };
const IS: Record<Look, string> = { incident: "has an open incident", maintenance: "is in maintenance", ok: "has no open incident", unread: "could not be read just now" };
const vendors = (n: number) => `${n} ${n === 1 ? "vendor" : "vendors"}`;

// `failed`: the snapshot could not be read, so the map is drawn without anyone's state. `memo`: the page around it
// renders every second for its clock, and the map is only drawn again when something in it changed.
export const VendorMap = memo(function VendorMap({ now, failed, edge }: { now?: Snapshot; failed: boolean; edge: string }) {
  const [graph, setGraph] = useState<Laid | null>();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        loadGraph().then((g) => setGraph(lay(g, (id) => source(id).category)), () => setGraph(null));
      },
      { rootMargin: "400px" },
    );
    near.observe(ref.current!);
    return () => near.disconnect();
  }, []);

  if (graph === null || graph?.nodes.length === 0) return null;
  return (
    <section ref={ref} className="border-t pt-24" aria-labelledby={graph ? "vendor-map" : undefined}>
      {/* Until it is drawn the section is only the height it will have, so nothing below moves when it is. */}
      {graph && (now || failed) ? <Shown graph={graph} now={now} edge={edge} /> : <div className="h-[1514px] sm:h-[1410px] lg:h-[951px]" />}
    </section>
  );
});

function Shown({ graph, now, edge }: { graph: Laid; now?: Snapshot; edge: string }) {
  const { nodes, edges } = graph; // nodes: the most listed first
  const look = (i: number) => lookOf(now?.vendors[nodes[i].id]);
  // The most listed vendor with an incident open as the page is read, else the most listed. Kept if that incident ends.
  const [picked, setPicked] = useState(() => Math.max(0, nodes.findIndex((n, i) => n.usedBy.length > 0 && look(i) === "incident")));
  const [side, setSide] = useState<Side>("usedBy");
  const pick = (i: number) => {
    setPicked(i);
    setSide(nodes[i].usedBy.length ? "usedBy" : "uses");
  };

  const s = source(nodes[picked].id);
  const state = look(picked);
  // Each linked vendor once, with the words for it.
  const links = useMemo(() => {
    const of = (from: "from" | "to", other: "from" | "to") => new Map(edges.filter((e) => e[from] === picked).map((e) => [e[other], e.link]));
    return { usedBy: of("to", "from"), uses: of("from", "to") };
  }, [edges, picked]);
  const event = state === "incident" ? now?.vendors[s.id]?.open?.find((o) => o.kind === "incident") : undefined;
  // Without the snapshot nothing is said about anyone's state.
  const fact = links.usedBy.size
    ? `${vendors(links.usedBy.size)} ${links.usedBy.size === 1 ? "lists" : "list"} ${now ? "it" : s.name} as a provider.`
    : `${now ? "It" : s.name} lists ${vendors(links.uses.size)} as ${links.uses.size === 1 ? "a provider" : "providers"}.`;

  return (
    <>
      <div className={cn(edge, "flex flex-wrap items-end justify-between gap-x-12 gap-y-7 pb-10 lg:h-40 lg:flex-nowrap")}>
        <div className="max-w-full lg:flex-1">
          <h2 id="vendor-map" className="text-[clamp(34px,4.8vw,70px)] leading-[1.02] font-medium tracking-[-0.04em] text-balance">
            Your vendors have vendors
          </h2>
          <p aria-live="polite" className="mt-4 text-[clamp(17px,1.6vw,22px)] leading-snug text-secondary-foreground max-sm:min-h-[3lh]">
            {now && (
              <>
                <span className="text-foreground">{s.name}</span> <span className={INK[state]}>{IS[state]}</span>.{" "}
              </>
            )}
            {fact}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-80">
          <Find graph={graph} onPick={pick} />
          <div className="-mx-2 flex flex-wrap">
            {PICKS.map((id) => {
              const i = nodes.findIndex((n) => n.id === id);
              return (
                i >= 0 && (
                  <Button key={id} variant="ghost" size="xs" aria-pressed={i === picked} className={cn("max-sm:h-9 max-sm:last:hidden", i !== picked && "text-muted-foreground")} onClick={() => pick(i)}>
                    {source(id).name}
                  </Button>
                )
              );
            })}
          </div>
        </div>
      </div>

      <div className="border-t lg:grid lg:h-[790px] lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex h-[440px] flex-col sm:h-[620px] lg:h-auto">
          <Drawing graph={graph} look={look} picked={picked} side={side} lit={links[side]} label={now ? `${s.name} ${IS[state]}. ${fact}` : fact} edge={edge} states={!!now} onPick={pick} />
        </div>
        <aside aria-label={s.name} className={cn("flex flex-col border-t py-6 lg:border-t-0 lg:border-l", edge, "lg:px-6")}>
          <div className="flex items-center gap-3">
            <Logo source={s} />
            <div>
              <h3 className="text-lg leading-tight font-medium tracking-tight">{s.name}</h3>
              {now && <p className={cn("text-sm text-muted-foreground", INK[state])}>{IS[state].replace(/^./, (c) => c.toUpperCase())}</p>}
            </div>
          </div>
          {event && <p className="mt-3 text-sm leading-5 wrap-anywhere">{event.title}</p>}
          <SegmentedControl className="mt-5 w-full" role="group" aria-label="Which links to show">
            {(["usedBy", "uses"] as const).map((way) => (
              <SegmentedControlItem key={way} className={cn("flex-1", side !== way && "text-muted-foreground")} aria-pressed={side === way} data-pressed={side === way ? "" : undefined} disabled={!links[way].size} onClick={() => setSide(way)}>
                {way === "usedBy" ? `${links.usedBy.size} ${links.usedBy.size === 1 ? "lists" : "list"} it` : `It lists ${links.uses.size}`}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <Words key={`${picked} ${side}`} graph={graph} links={links[side]} onPick={pick} />
        </aside>
      </div>
    </>
  );
}

function Find({ graph, onPick }: { graph: Laid; onPick: (i: number) => void }) {
  const items = useMemo(() => graph.nodes.map((n, value) => ({ value, label: source(n.id).name })), [graph]);
  const [typed, setTyped] = useState("");
  return (
    <Combobox
      items={items}
      limit={8}
      autoHighlight
      value={null as (typeof items)[number] | null}
      inputValue={typed}
      onInputValueChange={setTyped}
      onValueChange={(v) => {
        if (v) onPick(v.value);
        setTyped("");
      }}
    >
      <ComboboxInput aria-label="Find a vendor" placeholder="Find a vendor" startAddon={<SearchIcon />} showTrigger={false} />
      <ComboboxPopup>
        <ComboboxEmpty>Not on the map</ComboboxEmpty>
        <ComboboxList>
          {(item: (typeof items)[number]) => (
            <ComboboxItem key={item.value} value={item} className="grid-cols-[0_minmax(0,1fr)]">
              <span className="flex items-center gap-2">
                <Logo source={source(graph.nodes[item.value].id)} small />
                {item.label}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

// ---------- the evidence ----------

const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// The links in the vendors' own words, as many at a time as fit the panel whole, so nothing is cut and nothing scrolls.
function Words({ graph, links, onPick }: { graph: Laid; links: Map<number, Link>; onPick: (i: number) => void }) {
  const pages = useMemo(() => {
    const clear = (l: Link) => l.says.length <= 140 && /\b[a-z]{4,}\b.*\b[a-z]{4,}\b/.test(l.says); // these lead: short, and more than product names
    const out: [number, Link][][] = [[]];
    let room = ROOM;
    for (const row of [...links].sort((a, b) => Number(clear(b[1])) - Number(clear(a[1])) || a[0] - b[0])) {
      const need = 64 + 20 * Math.ceil(row[1].says.length / 44); // ponytail: line count guessed from length, on the safe side
      if (need > room && out.at(-1)!.length) {
        out.push([]);
        room = ROOM;
      }
      out.at(-1)!.push(row);
      room -= need;
    }
    return out;
  }, [links]);
  const [page, setPage] = useState(0);
  const before = pages.slice(0, page).reduce((n, p) => n + p.length, 0);
  return (
    <>
      <ul className="mt-6 flex min-h-[500px] flex-col gap-5 text-sm sm:max-lg:grid sm:max-lg:min-h-[340px] sm:max-lg:grid-cols-2 sm:max-lg:content-start sm:max-lg:gap-x-10">
        {pages[page].map(([i, l]) => {
          const s = source(graph.nodes[i].id);
          return (
            <li key={i}>
              <button type="button" className="flex items-center gap-2 font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => onPick(i)}>
                <Logo source={s} small />
                {s.name}
              </button>
              <p className="mt-1 leading-5 wrap-anywhere text-secondary-foreground">&ldquo;{l.says}&rdquo;</p>
              <p className="text-xs leading-5 text-muted-foreground">
                {l.url.startsWith("https://") ? (
                  <a href={l.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                    {l.source === "list" ? "Its provider list" : "Its own page"}
                  </a>
                ) : (
                  "Its own words"
                )}
                , read {day(l.checked)}
              </p>
            </li>
          );
        })}
      </ul>
      {pages.length > 1 && (
        <div className="mt-auto flex items-center gap-1 pt-3 text-xs text-muted-foreground tabular-nums">
          <span className="mr-auto">
            {before + 1} to {before + pages[page].length} of {links.size}
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Previous links" disabled={!page} onClick={() => setPage(page - 1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next links" disabled={page === pages.length - 1} onClick={() => setPage(page + 1)}>
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </>
  );
}
const ROOM = 500; // px, the list's own height below

// ---------- the drawing ----------

type Spot = { x: number; y: number; r: number };
const NARROW = 600;

// Where everything goes, in pixels. Wide: the islands, moved apart sideways until they fill the width. Narrow: only the
// selected vendor, with its links around it, the most listed nearest.
function place({ nodes, sectors }: Laid, w: number, h: number, picked: number, lit: Map<number, Link>) {
  const spots = new Map<number, Spot>();
  if (w < NARROW) {
    const ring = [...lit.keys()].sort((a, b) => a - b);
    ring.forEach((i, j) => {
      const d = 0.3 + 0.7 * Math.sqrt((j + 0.5) / ring.length), a = j * Math.PI * (3 - Math.sqrt(5)) - Math.PI / 2;
      spots.set(i, { x: w / 2 + d * (w / 2 - 22) * Math.cos(a), y: h / 2 + d * (h / 2 - 26) * Math.sin(a), r: Math.max(3, nodes[i].r * 0.6) });
    });
    spots.set(picked, { x: w / 2, y: h / 2, r: 18 });
    return { spots, islands: [] };
  }
  const top = Math.min(...sectors.map((s) => s.y - s.r)), bottom = Math.max(...sectors.map((s) => s.y + s.r));
  const wide = (f: number) => {
    const left = Math.min(...sectors.map((s) => s.x * f - s.r)), right = Math.max(...sectors.map((s) => s.x * f + s.r));
    return { left, width: right - left };
  };
  let f = 1;
  const k = Math.min((h - 56) / (bottom - top), (w - 40) / wide(1).width);
  while (f < 1.8 && wide(f + 0.02).width * k <= w - 40) f += 0.02;
  const { left, width } = wide(f);
  const [ox, oy] = [(w - width * k) / 2 - left * k, (h - (bottom - top) * k) / 2 - top * k + 8];
  const put = (n: Spot, s: Spot) => ({ x: ox + (s.x * f + n.x - s.x) * k, y: oy + n.y * k, r: Math.max(n.r * k, 1.5) });
  nodes.forEach((n, i) => spots.set(i, put(n, sectors[n.sector])));
  return { spots, islands: sectors.map((s) => ({ ...put(s, s), name: s.name })) };
}

function Drawing({ graph, look, picked, side, lit, label, edge, states, onPick }: { graph: Laid; look: (i: number) => Look; picked: number; side: Side; lit: Map<number, Link>; label: string; edge: string; states: boolean; onPick: (i: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<number | null>(null);
  const [seen, setSeen] = useState(false);
  const [, redraw] = useState(0);
  const grown = useRef({ of: "", p: 0 }); // how far the selected vendor's links have been drawn, 0 to 1
  const { spots, islands } = useMemo(() => place(graph, w, h, picked, lit), [graph, w, h, picked, lit]);

  useEffect(() => {
    const canvas = ref.current!;
    const size = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    size.observe(canvas);
    const view = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.3 });
    view.observe(canvas);
    const theme = new MutationObserver(() => redraw((n) => n + 1)); // the theme is a class on <html>
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => [size, view, theme].forEach((o) => o.disconnect());
  }, []);

  // Drawn again after any render: that is only when something here changed. Links grow once for each selection.
  useEffect(() => {
    if (!w) return;
    const of = `${picked} ${side}`;
    if (grown.current.of !== of) grown.current = { of, p: 0 };
    const g = grown.current;
    if (seen && matchMedia("(prefers-reduced-motion: reduce)").matches) g.p = 1;
    const paint = () => draw(ref.current!, { graph, spots, islands, look, picked, lit, hover, w, h, p: 1 - (1 - g.p) ** 3 });
    paint();
    if (!seen || g.p === 1) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      g.p = Math.min(1, g.p + Math.max(0, t - last) / 550);
      last = t;
      paint();
      if (g.p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  });

  const hit = (e: React.MouseEvent) => {
    const { left, top } = ref.current!.getBoundingClientRect();
    let best: number | null = null, near = w < NARROW ? 22 : 9;
    for (const [i, s] of spots) {
      const d = Math.hypot(s.x - (e.clientX - left), s.y - (e.clientY - top)) - s.r;
      if (d < near) [best, near] = [i, d];
    }
    return best;
  };

  const name = source(graph.nodes[picked].id).name;
  return (
    <>
      <canvas
        ref={ref}
        role="img"
        aria-label={label}
        className={cn("min-h-0 w-full flex-1", hover !== null && "cursor-pointer")}
        onPointerMove={(e) => e.pointerType === "mouse" && setHover(hit(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const i = hit(e);
          if (i !== null) onPick(i);
          setHover(null);
        }}
      />
      <p className={cn(edge, "pb-4 text-xs text-muted-foreground")}>
        {w >= NARROW ? `${vendors(graph.nodes.length)}, grouped by sector.` : side === "usedBy" ? `The vendors that list ${name}.` : `The vendors ${name} lists.`} Bigger circles are listed by more vendors.
        {states && (
          <>
            {" "}
            <span className="text-sig-down">Red</span> has an open incident, <span className="text-sig-maint">blue</span> is in maintenance.
          </>
        )}
      </p>
    </>
  );
}

type Scene = { graph: Laid; spots: Map<number, Spot>; islands: (Spot & { name: string })[]; look: (i: number) => Look; picked: number; lit: Map<number, Link>; hover: number | null; w: number; h: number; p: number };

function draw(canvas: HTMLCanvasElement, { graph, spots, islands, look, picked, lit, hover, w, h, p }: Scene) {
  const ctx = canvas.getContext("2d")!;
  const css = getComputedStyle(canvas);
  const [fg, muted, down, maint, line, back] = ["--foreground", "--muted-foreground", "--sig-down", "--sig-maint", "--border", "--background"].map((v) => css.getPropertyValue(v).trim());
  const dpr = devicePixelRatio || 1;
  const [cw, ch] = [Math.round(w * dpr), Math.round(h * dpr)];
  if (canvas.width !== cw || canvas.height !== ch) [canvas.width, canvas.height] = [cw, ch];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const disc = (s: Spot, r = s.r) => {
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
  };

  // Another vendor under the pointer lights up everything one link away from it; else the selected one, one side of it.
  const looked = hover !== null && hover !== picked && islands.length > 0;
  const focus = looked ? hover : picked;
  const near = looked ? around(graph.nodes, hover) : new Set([picked, ...lit.keys()]);
  const grow = looked ? 1 : p;

  for (const s of islands) {
    disc(s);
    ctx.globalAlpha = 0.03;
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The links, each a slight arc, so those to one island stay apart.
  const at = spots.get(focus)!;
  ctx.strokeStyle = fg;
  ctx.lineWidth = 1;
  ctx.globalAlpha = near.size > 60 ? 0.28 : 0.45;
  ctx.beginPath();
  for (const i of near) {
    const s = spots.get(i);
    if (!s || i === focus) continue;
    const [dx, dy] = [(s.x - at.x) * grow, (s.y - at.y) * grow];
    ctx.moveTo(at.x, at.y);
    ctx.quadraticCurveTo(at.x + dx / 2 - dy * 0.1, at.y + dy / 2 + dx * 0.1, at.x + dx, at.y + dy);
  }
  ctx.stroke();

  // Vendors: red with an open incident, blue in maintenance, else grey. Colour only means state.
  for (const [i, s] of spots) {
    const state = look(i);
    ctx.globalAlpha = near.has(i) ? 1 : 0.3;
    ctx.fillStyle = state === "incident" ? down : state === "maintenance" ? maint : near.has(i) ? fg : muted;
    disc(s);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  ctx.strokeStyle = fg;
  disc(spots.get(picked)!, spots.get(picked)!.r + 4);
  ctx.stroke();

  // Names: the vendor looked at, the sectors, then the most listed. One that would sit on a name already written, or
  // hide a large lit circle, is left out.
  const large = [...near].map((i) => spots.get(i)).filter((s): s is Spot => !!s && s.r > 5);
  const taken: [number, number, number, number][] = [];
  const write = (text: string, x: number, y: number, size: number, weight: number, ink: string) => {
    ctx.font = `${weight} ${size}px ${css.fontFamily}`;
    const half = ctx.measureText(text).width / 2 + 4;
    x = Math.min(Math.max(x, half), w - half);
    const box: [number, number, number, number] = [x - half, y - 2, x + half, y + size + 3];
    if (box[3] > h || taken.some((t) => t[0] < box[2] && box[0] < t[2] && t[1] < box[3] && box[1] < t[3])) return;
    if (ink === fg && weight < 600 && large.some((c) => c.y + c.r > box[1] + 2 && c.y - c.r < box[3] && c.x + c.r > box[0] + 3 && c.x - c.r < box[2] - 3)) return;
    taken.push(box);
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.strokeStyle = back;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y);
  };
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const name = (i: number, size: number, weight: number, more = "") => {
    const s = spots.get(i)!;
    write(source(graph.nodes[i].id).name + more, s.x, s.y + s.r + (i === picked ? 7 : 3), size, weight, fg);
  };
  if (hover !== null && hover !== picked) {
    const { usedBy, uses } = graph.nodes[hover];
    name(hover, 14, 600, usedBy.length ? `, listed by ${new Set(usedBy).size}` : `, lists ${new Set(uses).size}`);
  }
  name(focus, 14, 600);
  for (const s of islands) write(s.name, s.x, s.y - s.r - 7, 12, 500, muted);
  for (const i of [...near].sort((a, b) => a - b).slice(0, islands.length ? 40 : 16)) if (spots.has(i)) name(i, 11, 500);
}
