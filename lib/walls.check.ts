// Run: node --experimental-strip-types --no-warnings lib/walls.check.ts
// Several walls: the old single wall moves in whole and only once, and create, rename, duplicate and delete each touch
// one wall and leave the page a wall to show.
import assert from "node:assert/strict";
import { DEFAULT_IDS } from "./feeds.ts";
import { contents, create, currentWall, duplicate, FIRST_NAME, load, open, remove, rename, saveWalls, update, V1_KEY, WALLS_KEY, type Walls } from "./walls.ts";

let n = 0;
const id = () => `id${++n}`;
const stored = (s: Walls) => JSON.stringify(s);

// A v1 wall with everything it can hold, and a key this version does not know.
const v1 = {
  ids: ["github", "vercel", "stripe"],
  custom: [{ id: "custom:https://x.example/feed", name: "X", url: "https://x.example/feed", page: "https://x.example", category: "Custom" }],
  pins: { github: ["Actions", "API Requests"], stripe: [] },
  order: ["stripe", "custom:https://x.example/feed", "github", "vercel"],
  later: { kept: true },
};
const raw = JSON.stringify(v1);

// Migration is lossless: v1 becomes the first wall, current, with every key as it was.
const first = load(raw, null, id);
assert.equal(first.changed, true);
assert.equal(first.state.walls.length, 1);
assert.equal(currentWall(first.state).name, FIRST_NAME);
assert.deepEqual(contents(currentWall(first.state)), v1);
assert.equal(JSON.stringify(contents(currentWall(first.state))), raw, "the wall written back to v1 is byte-for-byte the old v1");

// And idempotent: with the walls stored, v1 (changed or not) is not read again, and nothing needs writing.
const again = load(raw, stored(first.state), id);
assert.equal(again.changed, false);
assert.deepEqual(again.state, first.state);
assert.deepEqual(load(JSON.stringify({ ids: ["slack"], custom: [] }), stored(first.state), id).state, first.state);
assert.equal(n, 1, "no new id was made after the first load");

// A new browser gets the starter wall; damaged storage is treated as none; a v1 without pasted feeds gets an empty list.
assert.deepEqual(contents(currentWall(load(null, null, id).state)), { ids: DEFAULT_IDS, custom: [] });
assert.deepEqual(contents(currentWall(load("{not json", "[]", id).state)), { ids: DEFAULT_IDS, custom: [] });
assert.deepEqual(contents(currentWall(load(JSON.stringify({ ids: ["github"] }), null, id).state)), { ids: ["github"], custom: [] });
// Walls stored with a current wall that no longer exists: the first wall is current, and the fix is written.
const lost = load(null, JSON.stringify({ current: "gone", walls: first.state.walls }), id);
assert.equal(lost.state.current, first.state.walls[0].id);
assert.equal(lost.changed, true);

// What a newer version may have stored is kept: a key on the whole, a key on a wall, and an entry this version cannot
// read. Nothing needed fixing, so nothing is rewritten; and a save writes all of it back, the unreadable entry included.
const newer = { current: first.state.current, layout: "grid", walls: [{ ...first.state.walls[0], colour: "teal" }, { kind: "folder", walls: ["a"] }] };
const kept = load(null, JSON.stringify(newer), id);
assert.equal(kept.changed, false, "stored walls that need nothing are not rewritten");
assert.deepEqual(kept.state.walls.map((w) => w.id), [first.state.current]);
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null } });
saveWalls(rename(kept.state, first.state.current, "Renamed"));
const written = JSON.parse(store.get(WALLS_KEY)!);
assert.equal(written.layout, "grid");
assert.equal(written.walls[0].colour, "teal");
assert.equal(written.walls[0].name, "Renamed");
assert.deepEqual(written.walls[1], newer.walls[1], "the unreadable entry is written back as it was");
assert.equal(written.skipped, undefined);
assert.deepEqual(JSON.parse(store.get(V1_KEY)!), { ...v1, colour: "teal" });
// Only unreadable entries: a wall is made from v1, and the entries stay.
const none = load(raw, JSON.stringify({ walls: [{ kind: "folder" }] }), id);
assert.deepEqual(contents(currentWall(none.state)), v1);
assert.deepEqual(none.state.skipped, [{ kind: "folder" }]);
// A wall with no name gets one, and that fix is written.
const unnamed = load(null, JSON.stringify({ current: "a", walls: [{ ids: [], custom: [], id: "a" }] }), id);
assert.equal(unnamed.state.walls[0].name, FIRST_NAME);
assert.equal(unnamed.changed, true);

// Create: an empty wall at the end, not current until opened.
let s = create(first.state, "Office TV", "tv");
assert.deepEqual(s.walls.map((w) => w.name), [FIRST_NAME, "Office TV"]);
assert.deepEqual(contents(s.walls[1]), { ids: [], custom: [] });
assert.equal(s.current, first.state.current);
s = open(s, "tv");
assert.equal(currentWall(s).id, "tv");
assert.equal(open(s, "nope").current, "tv", "opening a wall that does not exist changes nothing");

// Update and rename touch one wall only.
const before = structuredClone(s.walls[0]);
s = update(s, "tv", { ids: ["slack"], custom: [], order: ["slack"] });
s = rename(s, "tv", "Lobby");
assert.deepEqual(s.walls[0], before);
assert.deepEqual(s.walls[1], { ids: ["slack"], custom: [], order: ["slack"], id: "tv", name: "Lobby" });

// Duplicate: right after the original, its own copy of everything, and editing it leaves the original alone.
s = duplicate(s, first.state.current, "dup");
assert.deepEqual(s.walls.map((w) => w.id), [first.state.current, "dup", "tv"]);
assert.equal(s.walls[1].name, `${FIRST_NAME} copy`);
assert.deepEqual(contents(s.walls[1]), v1);
s.walls[1].pins!.github.push("Pages");
s.walls[1].custom[0].name = "Y";
assert.deepEqual(s.walls[0], before, "the copy shares nothing with the original");
assert.equal(duplicate(s, "nope", "x"), s);
assert.equal(duplicate(rename(s, "dup", "  "), "dup", "d2").walls[2].name, "Untitled wall copy", "a wall with no name is copied as Untitled wall copy");

// Delete: another wall stays current; deleting the current one makes the first left current.
s = remove(s, "dup", "unused");
assert.deepEqual(s.walls.map((w) => w.id), [first.state.current, "tv"]);
assert.equal(s.current, "tv");
s = remove(s, "tv", "unused");
assert.deepEqual(s.walls.map((w) => w.id), [first.state.current]);
assert.equal(s.current, first.state.current);
// Deleting the last wall leaves a starter wall, current, so the wall page always has something to show.
s = remove(s, first.state.current, "fresh");
assert.deepEqual(s, { current: "fresh", walls: [{ ids: DEFAULT_IDS, custom: [], id: "fresh", name: FIRST_NAME }] });
assert.notEqual(s.walls[0].ids, DEFAULT_IDS, "the starter list is a copy, not the shared default");

console.log("walls: all checks passed. Migration is lossless and runs once; what a newer version stored is kept; create, rename, duplicate and delete touch one wall each");
