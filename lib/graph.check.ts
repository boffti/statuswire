// Run: node --experimental-strip-types --no-warnings lib/graph.check.ts
import assert from "node:assert/strict";
import { around, between, type Graph, lay, OTHER, pack, route, routes, weave } from "./graph.ts";

const l = (vendor: string) => ({ vendor, source: "list" as const, url: "https://x.example/sub", checked: "2026-12-21", says: "Hosting" });
const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);
const tools = ids("tool", 12), clouds = ids("cloud", 8), ais = ids("ai", 9);
// Every tool lists cloud0, three list ai0; ai0 lists cloud0; cloud1 lists cloud0; two lone sectors and one with none.
const g: Graph = {
  v: 1,
  providers: {
    cloud0: [...tools, "ai0", "cloud1", "shop", "chat", "blank"].map(l),
    ai0: tools.slice(0, 3).map(l),
    ...Object.fromEntries([...clouds.slice(1), ...ais.slice(1)].map((id) => [id, [l("tool0")]])),
  },
};
const sectorOf = (id: string) => ({ shop: "Commerce", chat: "Social", blank: "" })[id] ?? { t: "Tools", c: "Cloud", a: "AI" }[id[0]]!;
const m = lay(g, sectorOf);
const ix = (id: string) => m.nodes.findIndex((n) => n.id === id);
const named = (x: [number, number][]) => x.map(([s, n]) => [m.sectors[s].name, n]);

// Small sectors, and vendors with none, share Other, which comes last; the most depended on comes first.
assert.deepEqual(m.sectors.map((s) => [s.name, s.vendors.length]), [["Cloud", 8], ["AI", 9], ["Tools", 12], [OTHER, 3]]);
assert.equal(m.sectors.flatMap((s) => s.vendors).length, m.nodes.length, "every vendor is on one island");
assert.ok(m.sectors.every((s, i) => s.vendors.every((v) => m.nodes[v].sector === i)));
assert.deepEqual([m.sectors[0].x, m.sectors[0].y], [0, 0], "the most depended on is in the middle");
assert.deepEqual([m.nodes[0].id, m.nodes[0].x, m.nodes[0].y], ["cloud0", 0, 0], "and its most listed vendor in the middle of it");

// Nothing overlaps, and every vendor is inside its island.
const clear = (cs: { x: number; y: number; r: number }[]) => cs.every((a, i) => cs.slice(i + 1).every((b) => Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r));
assert.ok(clear(m.nodes) && clear(m.sectors) && clear(pack([20, 3, 3, 9, 1, 14], 2)));
assert.ok(m.nodes.every((n) => Math.hypot(n.x - m.sectors[n.sector].x, n.y - m.sectors[n.sector].y) + n.r <= m.sectors[n.sector].r));
assert.deepEqual(lay(g, sectorOf), m, "the same graph lays out the same way");

assert.deepEqual([...around(m.nodes, ix("tool1"))].map((i) => m.nodes[i].id).sort(), ["ai0", "cloud0", "tool1"]);
// Tools: 12 to cloud0 and tool0 to 7 more clouds; 3 to ai0 and tool0 to 8 more.
const t = between(m, 2);
assert.deepEqual([named(t.uses), named(t.usedBy), t.inside], [[["Cloud", 19], ["AI", 11]], [], 0]);
const c = between(m, 0);
assert.deepEqual([named(c.uses), named(c.usedBy), c.inside], [[], [["Tools", 19], [OTHER, 3], ["AI", 1]], 1]);

// A web: shop -> a, b; a -> c; b -> c; c -> d -> e -> shop (a loop) and c -> a (back a step). Three steps out, no further.
const chain: Graph = { v: 1, providers: { a: [l("shop"), l("c")], b: [l("shop")], c: [l("a"), l("b")], d: [l("c")], e: [l("d")], shop: [l("e")] } };
const flat = lay(chain, () => "Tools");
const id = (i: number) => flat.nodes[i].id, no = (name: string) => flat.nodes.findIndex((n) => n.id === name);
const w = weave(flat, no("shop"), "uses");
assert.deepEqual(w.web.rings.map((r) => r.vendors.map(id).sort()), [["a", "b"], ["c"], ["d"]]);
assert.ok(!w.web.level.has(no("e")), "a fourth step is not shown");
assert.deepEqual(w.edges.map((e) => `${id(e.from)}>${id(e.to)}`).sort(), ["a>c", "b>c", "c>d", "shop>a", "shop>b"], "only links that lead outward");
assert.deepEqual([...routes(w.web, no("d"))].map(id).sort(), ["a", "b", "c", "d", "shop"], "both ways to d");
const one = route(w.web, no("d")).map(id);
assert.ok(one.length === 4 && one[0] === "shop" && one[3] === "d");
assert.deepEqual(route(w.web, no("shop")).map(id), ["shop"]);
const back = weave(flat, no("d"), "usedBy");
assert.deepEqual(back.web.rings.map((r) => r.vendors.map(id).sort()), [["c"], ["a", "b"], ["shop"]], "the other way round");
assert.deepEqual(back.edges.map((e) => `${id(e.from)}>${id(e.to)}`).sort(), ["a>c", "b>c", "c>d", "shop>a", "shop>b"]);
assert.deepEqual(weave(flat, no("shop"), "uses"), w, "the same web draws the same way");
for (const way of ["uses", "usedBy"] as const) {
  const big = weave(m, ix("cloud0"), way);
  assert.ok(clear([...big.web.level.keys()].map((i) => big.nodes[i])), "nothing overlaps in a web");
}

console.log("graph: all checks passed");
