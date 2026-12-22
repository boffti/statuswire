// The vendor map (app/map): who lists whom as a provider, from the feed service's /v1/graph.json, laid out as one island
// per sector (the catalogue's category). Position means sector, not closeness: only 6% of links stay inside one, about
// what chance gives (22 Dec 2026), so links alone never sort vendors into sectors. Pure, so lib/graph.check.ts can run it.
import type { Link } from "./live.ts";

export type Graph = { v: 1; providers: Record<string, Link[]> };
type Circle = { x: number; y: number; r: number };
// `uses`: the providers this vendor lists; `usedBy`: the vendors that list it. Indexes into `nodes`; `sector` into `sectors`.
export type Node = Circle & { id: string; sector: number; uses: number[]; usedBy: number[] };
export type Edge = { from: number; to: number; link: Link };
export type Sector = Circle & { name: string; vendors: number[] };
export type Laid = { nodes: Node[]; edges: Edge[]; sectors: Sector[] };

export const OTHER = "Other";
const SMALL = 8; // a sector with fewer vendors than this on the map joins Other
const GAP = 5, RIM = 14, SEA = 26; // between vendors, from the vendors to the island's edge, and between islands

// Puts each circle, in the order given, at the free spot nearest the middle, walking an even spiral out from it.
// ponytail: tries every spot against every placed circle; quick for the 70 or so vendors of the largest sector.
export function pack(radii: number[], gap: number): Circle[] {
  const placed: Circle[] = [];
  for (const r of radii)
    for (let i = 0; ; i++) {
      const d = 2 * Math.sqrt(i), a = i * Math.PI * (3 - Math.sqrt(5));
      const [x, y] = [d * Math.cos(a), d * Math.sin(a)];
      if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + gap)) continue;
      placed.push({ x, y, r });
      break;
    }
  return placed;
}

// Every vendor once, the most listed first, so they take the middle of their island. The same graph always lays out the same.
export function lay(g: Graph, sectorOf: (id: string) => string): Laid {
  const by = new Map<string, number>();
  for (const [p, links] of Object.entries(g.providers)) {
    by.set(p, (by.get(p) ?? 0) + links.length);
    for (const l of links) by.set(l.vendor, by.get(l.vendor) ?? 0);
  }
  const nodes: Node[] = [...by]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, n]) => ({ id, x: 0, y: 0, r: 2.5 + Math.sqrt(n) * 1.1, sector: 0, uses: [], usedBy: [] }));
  const at = new Map(nodes.map((n, i) => [n.id, i]));
  const edges: Edge[] = [];
  for (const [p, links] of Object.entries(g.providers))
    for (const link of links) {
      const from = at.get(link.vendor)!, to = at.get(p)!;
      edges.push({ from, to, link });
      nodes[from].uses.push(to);
      nodes[to].usedBy.push(from);
    }

  const named = Map.groupBy(nodes.keys(), (i) => sectorOf(nodes[i].id) || OTHER);
  const other = [...named].filter(([name, v]) => name === OTHER || v.length < SMALL).flatMap(([, v]) => v).sort((a, b) => a - b);
  const listed = (v: number[]) => v.reduce((sum, i) => sum + nodes[i].usedBy.length, 0);
  // The sectors most depended on first, so they take the middle of the map; Other last.
  const groups = [...named].filter(([name, v]) => name !== OTHER && v.length >= SMALL).sort((a, b) => listed(b[1]) - listed(a[1]) || a[0].localeCompare(b[0]));
  if (other.length) groups.push([OTHER, other]);

  const inside = groups.map(([, v]) => pack(v.map((i) => nodes[i].r), GAP));
  const islands = pack(inside.map((cs) => Math.max(...cs.map((c) => Math.hypot(c.x, c.y) + c.r)) + RIM), SEA);
  const sectors = groups.map(([name, vendors], s) => {
    vendors.forEach((i, j) => Object.assign(nodes[i], { x: islands[s].x + inside[s][j].x, y: islands[s].y + inside[s][j].y, sector: s }));
    return { ...islands[s], name, vendors };
  });
  return { nodes, edges, sectors };
}

// A vendor and everything one link away, for the highlight.
export const around = (nodes: Node[], i: number) => new Set([i, ...nodes[i].uses, ...nodes[i].usedBy]);

// How many links go from sector `s` to each sector and to it from each, most first; `inside` stay within it.
export function between({ nodes, edges }: Laid, s: number) {
  const uses = new Map<number, number>(), usedBy = new Map<number, number>();
  let inside = 0;
  for (const e of edges) {
    const [from, to] = [nodes[e.from].sector, nodes[e.to].sector];
    if (from === s && to === s) inside++;
    else if (from === s) uses.set(to, (uses.get(to) ?? 0) + 1);
    else if (to === s) usedBy.set(from, (usedBy.get(from) ?? 0) + 1);
  }
  const most = (m: Map<number, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return { uses: most(uses), usedBy: most(usedBy), inside };
}

// ---------- one vendor's web: its providers, their providers, and so on ----------

export type Way = "uses" | "usedBy"; // towards its providers, or towards the vendors that list it
// `level`: steps from the centre, for the vendors shown; `before`: for each, the vendors one step nearer that lead to it.
export type Web = { centre: number; way: Way; level: Map<number, number>; before: Map<number, number[]>; rings: { r: number; vendors: number[] }[] };
// ponytail: three steps. By the fourth nearly every web has the same few hundred vendors, since most reach the same hubs.
export const STEPS = 3;

// The same graph drawn around one vendor, a ring a step, keeping only the links on a shortest route from it. Indexes into
// `nodes` stay as they were; a vendor not in `level` is not shown.
export function weave(g: Laid, centre: number, way: Way): Laid & { web: Web } {
  const level = new Map([[centre, 0]]), before = new Map<number, number[]>([[centre, []]]);
  const nodes = g.nodes.map((n) => ({ ...n, x: 0, y: 0 }));
  const rings: Web["rings"] = [];
  let last = [centre], radius = 0;
  for (let step = 1; step <= STEPS; step++) {
    // In the order of the vendors that lead to them, so a vendor sits near its own way in.
    const ring: number[] = [];
    for (const v of last)
      for (const o of nodes[v][way]) {
        if (!level.has(o)) {
          level.set(o, step);
          before.set(o, []);
          ring.push(o);
        }
        if (level.get(o) === step) before.get(o)!.push(v);
      }
    if (!ring.length) break;
    const need = ring.map((v) => 2 * nodes[v].r + GAP), all = need.reduce((a, b) => a + b, 0);
    radius = Math.max(radius + 70, all / (2 * Math.PI) + GAP);
    let along = -all / 4; // a quarter turn back, so the first is at the top
    ring.forEach((v, j) => {
      const a = ((along + need[j] / 2) / all) * 2 * Math.PI;
      Object.assign(nodes[v], { x: radius * Math.cos(a), y: radius * Math.sin(a) });
      along += need[j];
    });
    rings.push({ r: radius, vendors: ring });
    last = ring;
  }
  const edges = g.edges.filter((e) => {
    const [near, far] = way === "uses" ? [e.from, e.to] : [e.to, e.from];
    return before.get(far)?.includes(near);
  });
  return { nodes, edges, sectors: [], web: { centre, way, level, before, rings } };
}

// Every vendor on a shortest route from the centre to `i`, both ends included.
export function routes({ before }: Web, i: number) {
  const on = new Set([i]);
  for (const v of on) for (const b of before.get(v) ?? []) on.add(b); // a Set's loop also visits what is added on the way
  return on;
}
// One of those routes, centre first.
export function route({ before }: Web, i: number) {
  const path = [i];
  while (before.get(path[0])?.length) path.unshift(before.get(path[0])![0]);
  return path;
}
