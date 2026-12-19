// Run: node --experimental-strip-types --no-warnings lib/wall-store.check.ts
// The catalog's changes to the wall keep the wall's own shape, and its search finds what a person types.
import assert from "node:assert/strict";
import { POPULAR } from "./feeds.ts";
import { findVendors, onWall, readWall, type Saved, withCustom, withVendor, writeWall } from "./wall-store.ts";
import { WALLS_KEY } from "./walls.ts";

const custom = { id: "custom:https://statuswire.example/feed", name: "Example", url: "https://statuswire.example/feed", page: "https://statuswire.example", category: "Custom" };
const s: Saved = { ids: ["github"], custom: [], pins: { github: ["API"] }, order: ["github"] };

const added = withVendor(s, "vercel", true);
assert.deepEqual(added.ids, ["github", "vercel"]);
assert.equal(withVendor(added, "vercel", true), added, "adding twice changes nothing");
const off = withVendor(added, "github", false);
assert.deepEqual(off.ids, ["vercel"]);
assert.deepEqual(off.pins?.github, [], "its pinned parts go with it");
assert.deepEqual(off.order, []);

const mine = withCustom(s, custom);
assert.ok(onWall(mine, custom.id));
assert.equal(withCustom(mine, custom), mine, "the same feed is not kept twice");
assert.ok(!onWall(withVendor(mine, custom.id, false), custom.id), "a pasted feed comes off too");

assert.ok(findVendors(POPULAR, "git", "all").some((p) => p.id === "github"));
assert.ok(findVendors(POPULAR, "GITHUBSTATUS", "all").some((p) => p.id === "github"), "domain, any case");
assert.ok(findVendors(POPULAR, "", "AI").every((p) => p.category === "AI"));
assert.equal(findVendors(POPULAR, "  ", "all").length, POPULAR.length);
assert.equal(findVendors(POPULAR, "zzzz-no-such-vendor", "all").length, 0);
// With several walls, the catalog reads the current wall and its change lands there only.
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, dispatchEvent: () => true });
const other = { ids: ["slack"], custom: [], id: "a", name: "Office TV" };
store.set(WALLS_KEY, JSON.stringify({ current: "b", walls: [other, { ...s, id: "b", name: "Mine" }] }));
assert.deepEqual(readWall(), s);
writeWall(withVendor(readWall(), "vercel", true));
const after = JSON.parse(store.get(WALLS_KEY)!);
assert.deepEqual(after.walls[0], other, "the other wall is untouched");
assert.deepEqual(after.walls[1], { ...s, ids: ["github", "vercel"], id: "b", name: "Mine" });
assert.deepEqual(readWall().ids, ["github", "vercel"]);
console.log("wall-store: ok");
