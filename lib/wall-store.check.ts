// Run: node --experimental-strip-types --no-warnings lib/wall-store.check.ts
// The catalog's changes to the wall keep the wall's own shape, and its search finds what a person types.
import assert from "node:assert/strict";
import { POPULAR } from "./feeds.ts";
import { changeWall, customOf, findVendors, onWall, putBack, type Saved, withCustom, withSource, withVendor } from "./wall-store.ts";
import { WALLS_KEY } from "./walls.ts";

const custom = { id: "custom:https://statuswire.example/feed", name: "Example", url: "https://statuswire.example/feed", page: "https://statuswire.example", category: "Custom" };
const s: Saved = { ids: ["github"], custom: [], pins: { github: ["API"] }, order: ["github"] };

const added = withVendor(s, "vercel", true);
assert.deepEqual(added.ids, ["github", "vercel"]);
assert.equal(withVendor(added, "vercel", true), added, "adding twice changes nothing");
const off = withVendor(added, "github", false);
assert.deepEqual(off.ids, ["vercel"]);
assert.deepEqual(off.pins, {}, "its pinned parts go with it, and so does its key");
assert.deepEqual(off.order, []);
assert.deepEqual(putBack(off, POPULAR.find((p) => p.id === "github")!, added), { ...added, ids: ["vercel", "github"] }, "undo brings back its parts and its place");
const feedOnly: Saved = { ids: [], custom: [custom] };
assert.deepEqual(putBack(withVendor(feedOnly, custom.id, false), custom, feedOnly).custom, [custom], "undo brings back a pasted feed, address and name");

const mine = withCustom(s, custom);
assert.ok(onWall(mine, custom.id));
assert.equal(withCustom(mine, custom), mine, "the same feed is not kept twice");
assert.ok(!onWall(withVendor(mine, custom.id, false), custom.id), "a pasted feed comes off too");
const arranged: Saved = { ...mine, pins: { [custom.id]: [] }, order: [custom.id, "github"] };
assert.ok(!JSON.stringify(withVendor(arranged, custom.id, false)).includes(custom.url), "and nothing of its address stays behind");

assert.ok(findVendors(POPULAR, "git", "all").some((p) => p.id === "github"));
assert.ok(findVendors(POPULAR, "GITHUBSTATUS", "all").some((p) => p.id === "github"), "domain, any case");
assert.ok(findVendors(POPULAR, "", "AI").every((p) => p.category === "AI"));
assert.equal(findVendors(POPULAR, "  ", "all").length, POPULAR.length);
assert.equal(findVendors(POPULAR, "zzzz-no-such-vendor", "all").length, 0);
// With several walls, a change lands on the wall it names and nowhere else, and the active wall stays active.
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, dispatchEvent: () => true });
const other = { ids: ["slack"], custom: [], id: "a", name: "Office TV" };
store.set(WALLS_KEY, JSON.stringify({ current: "b", walls: [other, { ...s, id: "b", name: "Mine" }] }));
const stored = () => JSON.parse(store.get(WALLS_KEY)!);
const vercel = POPULAR.find((p) => p.id === "vercel")!;
changeWall("a", (w) => withSource(w, vercel, true));
assert.deepEqual(stored(), { current: "b", walls: [{ ...other, ids: ["slack", "vercel"] }, { ...s, id: "b", name: "Mine" }] }, "only the wall picked, and it does not become active");
changeWall("a", (w) => withSource(w, custom, true));
assert.deepEqual(stored().walls[0].custom, [custom], "a pasted feed goes on whole");
changeWall("b", (w) => withSource(w, custom, true));
assert.deepEqual(customOf(stored().walls), [custom], "on two walls, listed once");
changeWall("a", (w) => withSource(w, custom, false));
assert.deepEqual([stored().walls[0].custom, stored().walls[1].custom], [[], [custom]], "off one wall, still on the other");
const same = JSON.stringify(stored());
changeWall("gone", (w) => withSource(w, vercel, true));
assert.equal(JSON.stringify(stored()), same, "a wall deleted in another tab: nothing changes");
console.log("wall-store: ok");
