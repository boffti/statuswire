// node --experimental-strip-types lib/account-walls.check.ts
import assert from "node:assert/strict";
import { OpenAPIHono } from "@hono/zod-openapi";
import { LIMITS } from "../server/limits.ts";
import type { OrganizationKit } from "../server/organization-routes.ts";
import { addWallRoutes } from "../server/wall-routes.ts";
import { type Asked, cannot, copyIn, isAsked, isStarter, merge, prepare, refreshed, same, taken, toOffer, tooMuch, unsent, unsentNames } from "./account-walls.ts";
import { POPULAR, type Source } from "./feeds.ts";
import { type Copy, type Saved, type SavedWall, starter, type Wall } from "./walls.ts";

let n = 0;
const id = () => `new${++n}`;
const feed = (url: string, name = "Feed"): Source => ({ id: `custom:${url}`, name, url, page: new URL(url).origin, category: "Custom" });
const [a, b] = [feed("https://a.example/feed?key=secret", "A"), feed("https://b.example/feed", "B")];
const wall = (id: string, s: Partial<Saved>, name = id): Wall => ({ ids: [], custom: [], ...s, id, name });
const w = (s: Partial<Saved>, name = "W"): SavedWall => prepare(wall("x", s, name));

// ---------- what is sent ----------

// A wall as a browser really holds one: a key of an older version, things twice, and what a removed feed left behind.
const messy = { ...wall("m", { ids: ["github", "github", "stripe"], custom: [a, { ...a, name: "again" }], pins: { [b.id]: [], stripe: [], github: ["Actions", "Actions"], gone: ["x"] }, order: [b.id, "stripe", "stripe", a.id] }, ""), old: 1 } as Wall;
const clean = prepare(messy);
assert.deepEqual(clean, { name: "", contents: { ids: ["github", "stripe"], custom: [a], pins: { github: ["Actions"] }, order: ["stripe", a.id] } });
assert.ok(!JSON.stringify(clean).includes(b.url), "nothing of a feed that is not on the wall, whose address can hold a key");
assert.deepEqual(prepare(clean), clean, "preparing twice changes nothing");
assert.ok(same(messy, clean));
assert.equal(prepare(wall("l", { custom: [feed("https://a.example/", "x".repeat(900))] })).contents.custom[0].name.length, LIMITS.wall.textLength);
assert.ok(prepare(wall("e", { custom: [feed("https://a.example/", `${"x".repeat(499)}😀`)] })).contents.custom[0].name.isWellFormed(), "no half of an emoji");

// The whole catalogue fits on one saved wall, in an order of its own. If this fails, raise LIMITS.wall.
{
  const ids = POPULAR.map((v) => v.id);
  assert.ok(ids.length <= LIMITS.wall.services, `${ids.length} services in the catalogue, ${LIMITS.wall.services} allowed on a wall`);
  assert.equal(tooMuch(w({ ids, order: ids.toReversed() })), null);
}

const feeds = (k: number) => Array.from({ length: k }, (_, i) => feed(`https://f${i}.example/`));
const parts = (k: number) => Array.from({ length: k }, (_, i) => `p${i}`);
assert.equal(tooMuch(w({ custom: feeds(50), ids: ["github"], pins: { github: parts(1000) } })), null);
assert.match(tooMuch(w({ custom: feeds(51) }))!, /more than 50 pasted feeds/);
assert.match(tooMuch(w({ ids: ["github"], pins: { github: parts(1001) } }))!, /more than 1000 chosen parts/);
assert.match(tooMuch(w({ custom: [{ ...feed("https://a.example/", "Mine"), page: undefined as unknown as string }] }))!, /“Mine”/);
assert.match(tooMuch(w({ custom: feeds(50).map((f) => ({ ...f, name: "x".repeat(500) })), ids: ["github"], pins: { github: parts(1000) } }))!, /more than a saved wall can/);

// The server's own rules take what prepare() makes and tooMuch() lets through.
{
  const app = new OpenAPIHono();
  const org = { id: "o", createWall: async () => ({ ok: true, id: "s1", version: 1, made: true }) };
  addWallRoutes(app, { enter: async () => ({ who: { userId: "u" }, org }), refuse: () => assert.fail() } as unknown as OrganizationKit);
  const log = console.log;
  const send = async (x: SavedWall) => {
    const body = { userId: "u", request: crypto.randomUUID(), ...x };
    console.log = () => {};
    const r = await app.request("/api/organizations/o/walls", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    console.log = log;
    return r.status;
  };
  assert.equal(await send({ name: messy.name, contents: messy }), 400, "as it is, it is refused");
  for (const x of [messy, starter("s"), wall("n", {}, "x".repeat(5000)), wall("big", { custom: feeds(50), ids: ["github"], pins: { github: parts(1000) } })]) assert.equal(await send(prepare(x)), 200, x.id);
}

// ---------- two people at once ----------

const base = w({ ids: ["github", "stripe"], custom: [a], pins: { github: ["Actions"] }, order: ["stripe", "github", a.id] });
{
  const mine = w({ ids: ["github", "stripe", "slack"], custom: [], pins: { github: ["Actions"] }, order: ["stripe", "github"] });
  const theirs = w({ ids: ["github", "npm"], custom: [a, b], pins: { github: ["Actions", "Pages"], npm: ["CLI"] }, order: [a.id, "github"] }, "Theirs");
  const both = merge(base, mine, theirs);
  assert.deepEqual(both.contents.ids.toSorted(), ["github", "npm", "slack"], "what each added is there, what each removed is not");
  assert.deepEqual(both.contents.custom, [b]);
  assert.deepEqual(both.contents.pins, { github: ["Actions", "Pages"], npm: ["CLI"] }, "parts, per service");
  assert.deepEqual(both.contents.order, ["github"], "their order: taking a feed off was not a new order. And nothing in it that is gone");
  assert.equal(both.name, "Theirs", "only they renamed it");
}
{
  const mine = w({ ...base.contents, pins: { github: ["API"] }, order: ["github", "stripe", a.id] }, "Mine");
  const theirs = w({ ...base.contents, ids: ["github", "stripe", "npm"], pins: { github: [], stripe: ["Payments"] }, order: [a.id, "stripe", "github"] }, "Theirs");
  const both = merge(base, mine, theirs);
  assert.deepEqual([both.name, both.contents.pins, both.contents.order], ["Mine", { github: ["API"], stripe: ["Payments"] }, ["github", "stripe", a.id]], "the same thing changed by both: mine, saved last");
}
{
  const mine = w({ ...base.contents, pins: { github: ["Actions"], stripe: ["Payments"] } });
  const both = merge(base, mine, w({ ids: ["npm"] }));
  assert.deepEqual([both.contents.ids, both.contents.pins], [["npm", "stripe"], { stripe: ["Payments"] }], "I chose parts of one they took off: it stays. The one I did not touch goes");
}
assert.ok(same(merge(base, base, w({ ids: ["npm"] }, "T")), w({ ids: ["npm"] }, "T")), "nothing of mine: theirs");
assert.ok(same(merge(base, w({ ids: ["npm"] }, "M"), base), w({ ids: ["npm"] }, "M")), "nothing of theirs: mine");

// ---------- the copy ----------

const org = { id: "o", name: "Acme", role: "owner" };
const empty: Copy = { who: "u", org, current: "", walls: [], saved: {}, sent: {}, gone: [] };
const server = (id: string, version: number, x: SavedWall) => ({ ...x, id, version });
const [one, two] = [server("s1", 1, w({ ids: ["github"] }, "One")), server("s2", 1, w({ ids: ["stripe"] }, "Two"))];

const first = refreshed(empty, [], id).copy;
assert.ok(first.walls.length === 1 && isStarter(first.walls[0]), "no walls: the starter wall");
assert.deepEqual(unsentNames(first), [], "which is not saved");
const edited = { ...first, walls: [{ ...first.walls[0], ids: ["github"] }] };
assert.equal(unsent(edited).length, 1, "until it is changed");
assert.deepEqual(refreshed(edited, [one], id).copy.walls.map((x) => x.name), ["One", "My wall"], "a changed starter wall is kept beside the server's");

const copy = refreshed(first, [one, two], id).copy;
assert.deepEqual([copy.walls.map((x) => x.name), copy.current], [["One", "Two"], copy.walls[0].id], "the untouched one makes way");
assert.deepEqual(unsentNames(copy), []);

const change = (c: Copy, i: number, s: Partial<Wall>): Copy => ({ ...c, walls: c.walls.map((x, k) => (k === i ? { ...x, ...s } : x)) });
{
  const mine = change(copy, 0, { ids: ["github", "npm"] });
  const now = refreshed(mine, [server("s1", 2, w({ ids: ["github", "slack"] }, "One!")), two], id).copy;
  assert.deepEqual([now.walls[0].name, now.walls[0].ids.toSorted()], ["One!", ["github", "npm", "slack"]], "their change is taken in under mine");
  assert.deepEqual(unsent(now).map((x) => x.id), [copy.walls[0].id], "and mine is still to be sent");
  assert.equal(now.saved[now.walls[0].id].version, 2);
}
{
  const gone = refreshed(copy, [two], id);
  assert.deepEqual([gone.copy.walls.map((x) => x.name), gone.deleted], [["Two"], [{ name: "One", kept: false }]]);
  assert.equal(gone.copy.current, gone.copy.walls[0].id, "another wall is current");
  const kept = refreshed(change(copy, 0, { ids: ["npm"] }), [], id);
  assert.deepEqual([kept.copy.walls.map((x) => x.name), kept.deleted.map((d) => d.kept)], [["One"], [true, false]], "an empty list never takes a change that is not saved");
  assert.equal(unsent(kept.copy).length, 1, "it is made again");
  const missing = { ...copy, walls: copy.walls.slice(1) };
  assert.deepEqual(unsentNames(missing), [], "one that is only missing was not deleted");
  assert.deepEqual(refreshed(missing, [one, two], id).copy.walls.map((x) => x.name), ["One", "Two"], "and comes back");
  const deleted = { ...missing, gone: [copy.walls[0].id] };
  assert.deepEqual(unsentNames(deleted), ["One"]);
  assert.deepEqual(refreshed(deleted, [one, two], id).copy.walls.map((x) => x.name), ["Two"], "one deleted here does not, before the server has deleted it");
}
{
  // A new wall that has had no answer, and has changed since. The server may have it already.
  const made = wall("local", { ids: ["npm"] }, "New\twall ");
  const waiting: Copy = { ...copy, walls: [...copy.walls, { ...made, ids: ["npm", "slack"] }], sent: { local: { ...prepare(made), request: "r" } } };
  const three = server("s3", 2, w({ ids: ["npm", "stripe"] }, "New wall"));
  assert.deepEqual(refreshed(waiting, [one, two, three], id).copy, waiting, "until it is known which it is, nothing new is taken in");
  const known = taken(waiting, "local", { id: "s3", version: 1, name: "New wall" });
  assert.deepEqual([known.sent, known.saved.local.contents.ids, known.walls[2].name, unsent(known).length], [{}, ["npm"], "New wall", 1], "what was sent is what both start from, and what changed since is still to be sent");
  assert.deepEqual(refreshed(known, [one, two, three], id).copy.walls[2].ids, ["npm", "stripe", "slack"], "so what a colleague added meanwhile stays too");
  assert.equal(taken({ ...waiting, sent: { local: { ...prepare(made), name: "New ", request: "r" } } }, "local", { id: "s3", version: 1, name: "New" }).saved.local.name, "New ", "a space at the end is no repair");
}
{
  // Added, sent, no answer, and taken off again.
  const s1 = copy.walls[0].id;
  const waiting: Copy = { ...copy, sent: { [s1]: w({ ids: ["github", "npm"] }, "One") } };
  const joined = (theirs: SavedWall) => refreshed(waiting, [server("s1", 2, theirs), two], id).copy.walls[0].ids;
  assert.deepEqual(joined(w({ ids: ["github", "npm"] }, "One")), ["github"], "it arrived: it stays off");
  assert.deepEqual(joined(w({ ids: ["github", "slack"] }, "One")), ["github", "slack"], "it did not, and a colleague saved");
  const still = refreshed({ ...change(copy, 0, { ids: ["github", "npm"] }), sent: waiting.sent }, [server("s1", 2, w({ ids: ["github", "slack"] }, "One")), two], id).copy;
  assert.deepEqual(still.walls[0].ids.toSorted(), ["github", "npm", "slack"], "never arrived and still wanted: not taken for removed by someone else");
}
{
  const c: Copy = { ...copy, walls: [...copy.walls, wall("n", {})], saved: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`f${i}`, one])) };
  assert.match(cannot(c, c.walls[2])!, /Acme has 50 walls/);
  assert.equal(cannot({ ...c, saved: copy.saved }, c.walls[2]), null, "room again: said no more");
}

// ---------- copying the browser's own walls ----------

const own = { current: "w2", walls: [starter("w1"), wall("w2", { ids: ["npm"] }, "Mine"), wall("w3", { custom: [a] }, "Feeds"), wall("w4", { ids: ["github"] }, "One")] };
const offer = (c: Copy, asked: Asked = {}, orgs = ["o"]) => toOffer(own, c, asked, orgs).map((x) => x.id);
assert.deepEqual(offer(copy), ["w2", "w3"], "not the untouched starter wall, nor one the account has already");
assert.deepEqual(offer(copy, { o: { copied: ["w2"] } }), ["w3"], "nor one copied before, even if it was changed there since");
assert.deepEqual(offer(copy, { other: { copied: ["w2", "w3"] } }, ["o", "other"]), [], "to any organization of this person's");
assert.deepEqual(offer(copy, { other: { copied: ["w2"] } }), ["w2", "w3"], "but somebody else's says nothing");
{
  const done = copyIn(copy, toOffer(own, copy, {}, ["o"]), own.current);
  assert.deepEqual([done.copied.length, done.left, done.copy.current], [2, [], copy.current]);
  assert.deepEqual(unsent(done.copy).map((x) => x.id), ["w2", "w3"]);
  assert.deepEqual(offer(done.copy), [], "a second click finds nothing to copy");
  assert.equal(copyIn(first, toOffer(own, first, {}, ["o"]), own.current).copy.current, "w2", "into an account with nothing: the wall that was on screen stays on screen");
  assert.ok(!copyIn(first, own.walls.slice(1), "").copy.walls.some(isStarter));
}
{
  const full: Copy = { ...copy, walls: Array.from({ length: 49 }, (_, i) => wall(`f${i}`, { ids: ["github"] })) };
  const done = copyIn(full, [wall("big", { custom: feeds(51) }, "Big"), ...own.walls.slice(1, 3)], "");
  assert.deepEqual([done.copied.map((x) => x.id), done.left.map((x) => x.wall.id)], [["w2"], ["big", "w3"]], "those that fit are copied");
  assert.match(done.left[0].why, /more than 50 pasted feeds/);
  assert.match(done.left[1].why, /Acme has 50 walls/);
}
assert.ok(isAsked({}) && isAsked({ o: { copied: ["w"], later: [] } }));
for (const bad of [null, [1], { o: null }, { o: { later: 5 } }, { o: { copied: [1] } }]) assert.ok(!isAsked(bad), JSON.stringify(bad));
console.log("account-walls: ok");
