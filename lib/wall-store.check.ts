// Run: node --experimental-strip-types --no-warnings lib/wall-store.check.ts
// The catalog's changes to the wall keep the wall's own shape, and its search finds what a person types.
import assert from "node:assert/strict";
import { POPULAR } from "./feeds.ts";
import { findVendors, onWall, type Saved, withCustom, withVendor } from "./wall-store.ts";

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
console.log("wall-store: ok");
