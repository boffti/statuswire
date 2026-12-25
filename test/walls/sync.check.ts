// node --experimental-strip-types --import ./test/walls/hooks.ts test/walls/sync.check.ts [seed] [runs]
// Keeping an organization's walls in step (lib/wall-sync.ts), in virtual browsers (world.ts): first each thing that once
// went wrong, by itself, then a while of everything at once, with a seed to run it again.
import assert from "node:assert/strict";
import { type Fate, Browser, makeServer, net, pretendToBeABrowser, run, type Server, Tab, unhandled } from "./world.ts";
import type { Answer } from "../../lib/accounts-api.ts";

process.env.NEXT_PUBLIC_MODE = "accounts";
pretendToBeABrowser();
const { unsentNames } = await import("../../lib/account-walls.ts");

const COPY = "statuswire:account-walls";
const OWN = "statuswire:walls";
const ASKED = "statuswire:walls-copied";
const only = process.env.ONLY;
const failures: string[] = [];

type World = { S: Server; ann: Browser; bob: Browser; lose: (on: (path: string, post: boolean) => boolean, how: Fate, times?: number) => void };
// ann owns both organizations and bob is in the first. Each has a computer and is signed in on it.
async function test(title: string, f: (w: World) => Promise<void>) {
  if (only && !title.includes(only)) return;
  const S = (net.server = makeServer());
  S.organization("o1", "Acme", { ann: "owner", bob: "member" });
  S.organization("o2", "Beta", { ann: "owner" });
  const [ann, bob] = [new Browser("ann"), new Browser("bob")];
  S.signIn(ann, "ann", "o1");
  S.signIn(bob, "bob", "o1");
  net.fate = () => ({});
  const lose: World["lose"] = (on, how, times = Infinity) => {
    net.fate = (path, o) => (on(path, o.method === "POST") && times-- > 0 ? how : {});
  };
  try {
    await f({ S, ann, bob, lose });
    assert.deepEqual(unhandled.splice(0).map(String), [], "nothing thrown and not caught");
  } catch (e) {
    unhandled.length = 0;
    failures.push(title);
    console.log(`FAILED ${title}\n  ${(e as Error).message.split("\n").slice(0, 12).join("\n  ")}`);
  }
  for (const t of [...ann.tabs, ...bob.tabs]) t.close(true);
}
const online = () => (net.fate = () => ({}));
const isSave = (path: string, post: boolean) => post && path.includes("/walls");
const names = (t: Tab) => t.page?.map((w) => `${w.name}[${[...w.ids, ...w.custom.map((f) => f.name)]}]`).join(" ") ?? null;
const said = (t: Tab) => t.toasts.map((x) => `${x.title}. ${x.description ?? ""}`).join(" | ");
// An organization with one wall that ann's browser knows.
async function begin({ ann }: World, ids = ["github"]) {
  const t = await Tab.open(ann);
  await run(1000);
  t.do((t) => t.walls.change((s) => t.walls.update(s, s.walls[0].id, { ids, custom: [] })));
  await run(3000);
  return t;
}

// ---------- who is here (A, B, C) ----------

await test("A: the last person's walls are not shown to the next, and their edits are not sent as the next one's", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "up" });
  t.put("secret");
  await run(2000);
  t.close(true);
  w.S.signIn(w.ann, "bob", "o1");
  net.fate = (path) => ({ up: path === "/api/me" ? 5000 : 50 });
  const u = await Tab.open(w.ann);
  await run(1000);
  assert.equal(names(u), null, "not known yet");
  u.do((t) => t.walls.change((s) => ({ ...s, walls: [] })));
  await run(12_000);
  assert.equal(names(u), "My wall[github]");
  assert.equal(w.S.list("o1"), "My wall[github]");
  assert.equal(said(u), "", "nor told about them");
  assert.ok(w.S.taken.every((x) => x.by === x.body.userId));
});

await test("A: the server cannot say who is here: the copy is shown and changed, and nothing is sent until it can", async (w) => {
  (await begin(w)).close();
  w.lose(() => true, { lost: "500" });
  const u = await Tab.open(w.ann);
  await run(1000);
  assert.equal(names(u), "My wall[github]");
  u.put("stripe");
  net.fate = (path) => (path === "/api/me" ? { lost: "500" } : {});
  await run(5000);
  assert.equal(w.S.list("o1"), "My wall[github]");
  assert.match(u.line, /not saved to Acme yet/);
  online();
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github,stripe]");
  assert.equal(u.line, "");
});

await test("A: another organization is open, and its walls cannot be read: neither set is shown", async (w) => {
  const t = await begin(w);
  w.S.sqlite.exec("UPDATE session SET active_organization_id = 'o2' WHERE user_id = 'ann'");
  w.S.sqlite.exec("DELETE FROM member WHERE id = 'o1 ann'");
  w.lose((path) => path.includes("/o2/walls"), { lost: "500" });
  t.show(true);
  await run(20_000);
  assert.equal(names(t), null);
  assert.equal(t.do((t) => t.sync.notLoaded()), "Beta");
  assert.equal(t.do((t) => t.walls.wallsOrganization()), null);
  online();
  await run(40_000);
  assert.equal(names(t), "My wall[github,vercel,cloudflare,openai,anthropic,slack]");
  assert.equal(t.do((t) => t.sync.notLoaded()), "");
});

await test("A, C: another tab opens another organization: what was not sent goes to the one it was made in", async (w) => {
  const t = await begin(w);
  t.put("stripe");
  const u = await Tab.open(w.ann);
  w.S.sqlite.exec("UPDATE session SET active_organization_id = 'o2' WHERE user_id = 'ann'");
  await run(5000);
  t.show(true);
  await run(5000);
  assert.equal(w.S.list("o1"), "My wall[github,stripe]");
  assert.equal(w.S.list("o2"), "");
  assert.equal(names(t), names(u));
  t.put("npm");
  await run(3000);
  assert.match(w.S.list("o2"), /^My wall\[.*npm\]$/);
});

await test("A, C: what the server will not take from the old organization is named, and not taken along", async (w) => {
  const t = await begin(w);
  w.lose((path, post) => post && path.includes("/o1/walls"), { lost: "500" });
  t.put("stripe");
  w.S.sqlite.exec("UPDATE session SET active_organization_id = 'o2' WHERE user_id = 'ann'");
  t.show(true);
  await run(5000);
  assert.equal(said(t), "Changes to “My wall” were not saved. They could not be saved.");
  assert.equal(w.S.list("o2"), "");
  assert.doesNotMatch(names(t)!, /stripe/);
});

await test("B: somebody else signed in, and this page has not noticed: the server refuses, and it is not tried again", async (w) => {
  const t = await begin(w);
  w.S.signIn(w.ann, "bob", "o1");
  t.put("stripe");
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github]");
  assert.equal(names(t), "My wall[github]");
  assert.equal(said(t), "");
});

await test("A: an answer about the person before, long on its way, does not take the walls of the one who is here now", async (w) => {
  const [t, v] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  net.fate = (path) => (isSave(path, true) ? { up: 3000 } : {});
  v.put("npm");
  await run(1100);
  t.show(true);
  await run(200);
  t.asleep = true; // it knows that it is ann, and waits for its turn
  await run(5000);
  v.close();
  w.S.signIn(w.ann, "bob", "o1");
  net.fate = (path, o, tab) => (o.method === "POST" ? { lost: "up" } : tab === t && path === "/api/me" ? { up: 3000 } : {});
  const u = await Tab.open(w.ann);
  await run(8000);
  u.put("stripe");
  t.wake();
  await run(100);
  online();
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github,npm,stripe]");
  assert.equal(names(t), "My wall[github,npm,stripe]");
});

await test("A: signed out elsewhere: the walls go, and what was not saved is named only to the person it belongs to", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "500" });
  t.put("stripe");
  await run(2000);
  w.S.sqlite.exec("DELETE FROM session WHERE user_id = 'ann'");
  const u = await Tab.open(w.ann);
  await run(3000);
  assert.ok(!w.ann.store.has(COPY));
  assert.equal(said(u), "Some changes to walls were not saved. You are signed out here.");
  assert.doesNotMatch(names(u)!, /stripe/);
  assert.doesNotMatch(names(t)!, /stripe/);
});

// ---------- answers that never come (D, E, G) ----------

for (const [then, act] of Object.entries<(w: World, t: Tab, other: Tab) => Promise<void>>({
  "nothing else": async () => {},
  "the page is loaded again": async ({ ann }, t) => (t.close(true), void (await Tab.open(ann))),
  "the wall is changed": async (_, t) => t.put("slack", true, "wnew"),
  "the wall is renamed": async (_, t) => t.do((t) => void t.walls.change((s) => t.walls.rename(s, "wnew", "Newer"))),
  "a colleague changes it": async (_, _t, other) => {
    other.show(true);
    await run(3000);
    other.put("stripe", true, other.page!.find((x) => x.name === "New")!.id);
    await run(2000);
  },
  "another wall is changed": async (_, t) => t.put("stripe"),
  "the page looks again": async (_, t) => t.show(true),
  "a second tab": async ({ ann }) => void (await Tab.open(ann)),
}))
  await test(`D: a new wall, its answer lost, then ${then}: it is made once`, async (w) => {
    const [t, other] = [await begin(w), await Tab.open(w.bob)];
    w.lose((path, post) => post && path.endsWith("/walls"), { lost: "down" }, 1);
    t.add("New", { ids: ["npm"] }, "wnew");
    await run(1300);
    await act(w, t, other);
    await run(60_000);
    const [first, made, ...more] = w.S.walls("o1");
    assert.deepEqual([first.name, more.length], ["My wall", 0], w.S.list("o1"));
    assert.ok(made.contents.ids.includes("npm"));
    if (then.includes("colleague")) assert.deepEqual(made.contents.ids, ["npm", "stripe"]);
    if (then.includes("is changed")) assert.match(w.S.list("o1"), /slack|stripe/);
  });

await test("D: a new wall, its answer lost, and deleted by a colleague: it does not come back", async (w) => {
  const t = await begin(w);
  w.lose((path, post) => post && path.endsWith("/walls"), { lost: "down" }, 1);
  t.add("New", { ids: ["npm"] }, "wnew");
  await run(1300);
  w.S.sqlite.exec("DELETE FROM wall WHERE name = 'New'");
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github]");
  assert.equal(names(t), "My wall[github]");
});

await test("E: added, the answer lost, and taken off again: it stays off", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "down" }, 1);
  t.put("stripe");
  await run(1300);
  t.put("stripe", false);
  await run(60_000);
  assert.deepEqual([w.S.list("o1"), names(t)], ["My wall[github]", "My wall[github]"]);
});

await test("E: added, never arrived, and a colleague saves: neither change is lost", async (w) => {
  const [t, other] = [await begin(w), await Tab.open(w.bob)];
  await run(1000);
  w.lose(isSave, { lost: "up" }, 1);
  t.put("stripe");
  await run(1300);
  other.put("npm");
  await run(60_000);
  assert.deepEqual(w.S.walls("o1")[0].contents.ids.toSorted(), ["github", "npm", "stripe"]);
});

await test("G: a yes that is cut off is no answer", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "body" }, 1);
  t.add("New", { ids: ["npm"] });
  await run(1500);
  assert.match(t.line, /not saved to Acme yet/);
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github] New[npm]");
  w.lose((path) => path === "/api/me", { lost: "body" });
  const u = await Tab.open(w.ann);
  await run(3000);
  assert.equal(names(u), "My wall[github] New[npm]", "nor does it say that nobody is signed in");
});

// ---------- what is stored (F, G, H) ----------

await test("F: walls missing from the copy are not deleted on the server", async (w) => {
  const t = await begin(w);
  t.add("Second", { ids: ["npm"] });
  await run(3000);
  t.close();
  const copy = JSON.parse(w.ann.store.get(COPY)!);
  w.ann.store.set(COPY, JSON.stringify({ ...copy, walls: copy.walls.slice(1) }));
  const u = await Tab.open(w.ann);
  await run(5000);
  assert.equal(w.S.list("o1"), "My wall[github] Second[npm]");
  assert.equal(names(u), "My wall[github] Second[npm]");
  u.do((t) => void t.walls.change((s) => t.walls.remove(s, s.walls[0].id, "x")));
  await run(3000);
  assert.equal(w.S.list("o1"), "Second[npm]", "one that a person deletes is");
});

const copyOf = (more: object) => JSON.stringify({ who: "ann", org: { id: "o1", name: "Acme", role: "owner" }, current: "x", walls: [{ id: "x", name: "X", ids: [], custom: [] }], saved: {}, sent: {}, gone: [], ...more });
const own = (wall: object) => JSON.stringify({ current: "w1", walls: [{ id: "x", name: "X", ids: ["npm"], custom: [], ...wall }, { id: "w1", name: "Mine", ids: ["npm"], custom: [] }] });
for (const [key, value] of [
  ...["null", "[]", "[1", '{"o1":null}', '{"o1":{"later":5}}', '{"o1":{"copied":[1]}}'].map((v) => [ASKED, v]),
  ...["null", "[1", "{}", copyOf({ walls: [null] }), copyOf({ walls: [] }), copyOf({ walls: [{ id: "x", name: "X" }] }), copyOf({ walls: [{ id: "__proto__", name: "X", ids: [], custom: [] }] }), copyOf({ saved: { x: null } }), copyOf({ sent: null }), copyOf({ gone: "x" }), copyOf({ org: null }), copyOf({ leaving: 1e300 })].map((v) => [COPY, v]),
  ...[{ pins: { npm: null } }, { custom: [null] }, { order: {} }, { name: 5 }, { ids: [5] }].map((v) => [OWN, own(v)]),
])
  await test(`G: damaged ${key.slice(11)} ${value.slice(0, 200)}`, async (w) => {
    await begin(w).then((t) => t.close());
    if (key !== OWN) w.ann.store.set(OWN, own({}));
    w.ann.store.set(key, value);
    const t = await Tab.open(w.ann);
    const look = () => t.do((t) => [t.sync.unsavedLine(), t.sync.notLoaded(), t.walls.wallsSnapshot(), t.walls.wallCount(), t.sync.offered(["o1"], true)]);
    look();
    await run(3000);
    assert.match(look()[4] as string, /w1/, "the one that can be read is still offered");
    assert.match(names(t)!, /My wall\[github\]/);
    let left = false;
    void t.do((t) => t.leave.signOut(() => (left = true)));
    await run(3000);
    assert.ok(left && !w.ann.store.has(COPY));
  });

await test("G: a browser that still has its single old wall is asked about it once", async (w) => {
  w.ann.store.set("statuswire:v1", '{"ids":["npm"],"custom":[]}');
  const t = await Tab.open(w.ann);
  await run(3000);
  const offer = () => t.do((t) => t.sync.offered(["o1"], true));
  const id = offer();
  assert.ok(id && offer() === id);
  void t.do((t) => t.sync.copyWalls("o1", [id], ["o1"]));
  await run(3000);
  assert.equal(offer(), "");
  assert.equal(w.S.list("o1"), "My wall[npm]");
});

await test("H: storage is full: it says so, still sends, and signing out still asks", async (w) => {
  const t = await begin(w);
  w.ann.room = [...w.ann.store.values()].join("").length + 20;
  w.lose(isSave, { lost: "500" });
  t.put("a-longer-name-of-a-service");
  assert.match(names(t)!, /a-longer/);
  await run(3000);
  assert.match(t.line, /not saved to Acme yet/);
  let left = false;
  void t.do((t) => t.leave.signOut(() => (left = true)));
  await run(20_000);
  assert.match(said(t), /^Changes to “My wall” are not saved yet/);
  assert.ok(!left);
  online();
  await run(60_000);
  assert.match(w.S.list("o1"), /a-longer/);
  assert.equal(said(t), "", "saved after all: no longer asked");
});

// ---------- every way out (I), and the rest ----------

const waysOut: Record<string, (t: Tab, done: () => void) => unknown> = {
  "signing out": (t, done) => t.do((t) => t.leave.signOut(done)),
  "opening another organization": (t, done) => t.do((t) => t.leave.openOrganization("o2", done)),
};
for (const [way, go] of Object.entries(waysOut)) {
  await test(`I: ${way}: what is not saved is sent first, also what is changed meanwhile`, async (w) => {
    const [t, u] = [await begin(w), await Tab.open(w.ann)];
    await run(1000);
    let gone = false;
    net.fate = () => ({ up: 2000, down: 2000 });
    t.put("stripe");
    void go(t, () => (gone = true));
    u.put("npm");
    await run(6000);
    assert.equal(names(u), null, "no more changes while it is under way");
    await run(60_000);
    assert.ok(gone);
    assert.equal(w.S.list("o1"), "My wall[github,stripe,npm]");
    assert.doesNotMatch(w.ann.store.get(COPY) ?? "", /"o1"/);
  });
  await test(`I: ${way}: what cannot be saved is named, and it is not done without a yes`, async (w) => {
    const t = await begin(w);
    let gone = false;
    w.lose(isSave, { lost: "500" });
    t.put("stripe");
    void go(t, () => (gone = true));
    await run(3000);
    assert.equal(said(t), "Changes to “My wall” are not saved yet. They could not be saved, and are lost if you go on.");
    assert.ok(!gone && names(t) === "My wall[github,stripe]");
    t.do((t) => t.toasts[0].actionProps!.onClick());
    await run(3000);
    assert.ok(gone);
    assert.equal(w.S.list("o2"), "");
  });
}
await test("I: a yes does not cover what is changed after it, while the way out waits for its turn", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "500", down: 4000 });
  t.put("stripe");
  void t.do((t) => t.leave.openOrganization("o2", () => {}));
  await run(12_000);
  t.do((t) => t.toasts.findLast((x) => x.actionProps)!.actionProps!.onClick());
  await run(500);
  t.put("npm");
  await run(12_000);
  assert.equal(names(t), "My wall[github,stripe,npm]");
  assert.match(said(t), /My wall” are not saved yet/);
  t.do((t) => t.toasts.findLast((x) => x.actionProps)!.actionProps!.onClick());
  await run(12_000);
  assert.doesNotMatch(w.ann.store.get(COPY) ?? "", /"o1"/);
});
await test("I: signing out is refused: everything is as it was", async (w) => {
  const t = await begin(w);
  w.lose((path) => path.includes("sign-out"), { lost: "500" });
  void t.do((t) => t.leave.signOut(() => assert.fail()));
  await run(3000);
  assert.equal(names(t), "My wall[github]");
  assert.equal(t.toasts.length, 1);
});
await test("I: from a page without walls, which has not asked who is here", async (w) => {
  const t = await begin(w);
  t.put("stripe");
  t.close(true);
  const u = await Tab.open(w.ann, false);
  let left = false;
  void u.do((t) => t.leave.signOut(() => (left = true)));
  await run(5000);
  assert.ok(left && !w.ann.store.has(COPY));
  assert.equal(w.S.list("o1"), "My wall[github,stripe]");
});
await test("I: the page that was signing out is gone: the walls come back", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  w.lose((path) => path.includes("sign-out"), { lost: "up", down: 10_000 });
  void t.do((t) => t.leave.signOut(() => {}));
  await run(1000);
  t.close(true);
  assert.equal(names(u), null);
  await run(70_000);
  assert.equal(names(u), "My wall[github]");
});

await test("I: a tab that slept on the way out does not take what another has changed since", async (w) => {
  (await begin(w)).close();
  w.ann.store.delete(COPY);
  net.fate = (path) => (path.endsWith("/open") ? { up: 100, down: 3000 } : path === "/api/me" ? {} : { lost: "500" });
  const t = await Tab.open(w.ann);
  await run(1000);
  void t.do((t) => t.leave.openOrganization("o1", () => {}));
  await run(500);
  t.asleep = true;
  net.fate = (_, o) => (o.method === "POST" ? { lost: "up" } : {});
  const u = await Tab.open(w.ann);
  await run(8000);
  u.put("stripe");
  t.wake();
  await run(100);
  assert.equal(names(u), "My wall[github,stripe]");
  online();
  await run(60_000);
  assert.equal(w.S.list("o1"), "My wall[github,stripe]");
});

await test("J: no room for a new wall, until a colleague deletes one", async (w) => {
  const row = w.S.sqlite.prepare("INSERT INTO wall (id, organization_id, name, contents, version, created_at, updated_at) VALUES (?, 'o1', ?, '{\"ids\":[],\"custom\":[]}', 1, 1, 1)");
  for (let i = 0; i < 50; i++) row.run(`s${i}`, `W${i}`);
  const t = await Tab.open(w.ann);
  await run(1000);
  t.add("New", { ids: ["npm"] });
  t.add("Newer", { ids: ["npm"] });
  await run(3000);
  assert.equal(t.line, "Not saved to Acme, and kept in this browser. “New”, “Newer”: no room, since Acme has 50 walls and that is the most.");
  w.S.sqlite.exec("DELETE FROM wall WHERE id IN ('s3', 's4')");
  await run(6 * 60_000);
  assert.equal(t.line, "");
  assert.match(w.S.list("o1"), /New\[npm\] Newer\[npm\]$/);
});

await test("L: a view link or an embed does not read the walls of the organization", async (w) => {
  (await begin(w)).close();
  const t = await Tab.open(w.ann, false);
  w.ann.reads = [];
  t.do((t) => [t.walls.canEdit(), t.walls.wallsOrganization(), t.walls.wallCount(), t.walls.wallsSnapshot()]);
  assert.ok(!w.ann.reads.includes(COPY) && !w.ann.reads.includes(OWN), String(w.ann.reads));
});

await test("N: a tab put to sleep in the middle of saving holds up no other", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  t.put("stripe");
  await run(1020); // sent, and no answer yet
  t.asleep = true;
  u.put("npm");
  await run(15_000);
  assert.equal(w.S.list("o1"), "My wall[github,stripe,npm]");
  let left = false;
  void u.do((t) => t.leave.signOut(() => (left = true)));
  await run(15_000);
  assert.ok(left);
  t.wake();
  await run(5000);
  assert.ok(!w.ann.store.has(COPY), "and it brings nothing back when it wakes");
});

// ---------- a turn that was taken over, and other late answers ----------

for (const [then, fourth] of [["and a save fails", { lost: "500" }], ["and a save is slow", { up: 2500 }], ["and storage takes nothing", { lost: "500" }]] as [string, Fate][])
  await test(`1: added and taken off again while the first answer is late, ${then}: it stays off`, async (w) => {
    if (then.includes("storage")) w.ann.room = 0;
    const t = await begin(w, ["1password"]);
    let n = 0;
    net.fate = (path, o) => (!isSave(path, o.method === "POST") ? {} : ++n === 1 ? { down: 9000 } : n === 4 ? fourth : {});
    t.put("1password", false);
    await run(1200);
    t.put("21st-dev");
    await run(6400);
    t.put("21st-dev", false);
    await run(60_000);
    assert.deepEqual([w.S.list("o1"), names(t)], ["My wall[]", "My wall[]"]);
  });

// up: how long the sign-out takes to arrive. In the last one the other tab gets its turn, and asks, before it does.
for (const [down, up] of [[9000, 50], [14_000, 50], [4000, 7000]])
  await test(`1: signed out within ${up / 1000} s while another tab waits ${down / 1000} s for its first list: the walls do not come back`, async (w) => {
    process.env.NEXT_PUBLIC_SIGNUP = "open"; // nothing in storage then tells the other tab
    (await begin(w)).close();
    w.ann.store.delete(COPY);
    net.fate = (path, _, tab) => (path.endsWith("/walls") && tab === t ? { down } : path.includes("sign-out") ? { up } : {});
    const u = await Tab.open(w.ann, false);
    let left = false;
    const out = () => void u.do((u) => u.leave.signOut(() => (left = true)));
    if (up > 50) out();
    const t: Tab = await Tab.open(w.ann);
    delete process.env.NEXT_PUBLIC_SIGNUP;
    await run(500);
    if (up === 50) out();
    for (let s = 0; s < 40; s++) {
      await run(500);
      assert.ok(!left || !w.ann.store.has(COPY), `there again ${s / 2} s later`);
    }
    assert.ok(left);
    assert.equal(t.do((t) => t.walls.copyShown()), null);
  });

await test("1: a tab wakes with an answer from before its turn was taken: it changes nothing", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  t.put("stripe");
  await run(1070); // the server has it, and the answer is on its way
  t.asleep = true;
  await run(1000);
  u.put("stripe", false);
  await run(4000);
  u.put("npm");
  await run(10_000);
  const before = w.ann.store.get(COPY);
  net.fate = () => ({ lost: "up" });
  t.wake();
  await run(20);
  assert.equal(w.ann.store.get(COPY), before);
  online();
  await run(60_000);
  assert.deepEqual([w.S.list("o1"), names(t), names(u)], Array(3).fill("My wall[github,npm]"));
});

await test("1: nobody is signed in, nor was: nothing is stored about walls", async (w) => {
  w.ann.cookie = null;
  const t = await Tab.open(w.ann);
  await run(20_000);
  t.show(true);
  await run(10 * 60_000);
  assert.deepEqual([...w.ann.store.keys()], ["statuswire:used-sign-in"]);
});

await test("1: two tabs do not keep each other busy while nothing can be saved", async (w) => {
  const t = await begin(w);
  await Tab.open(w.ann);
  await run(1000);
  let n = 0;
  net.fate = (path, o) => (isSave(path, o.method === "POST") ? (n++, { lost: "500" }) : {});
  t.put("stripe");
  await run(5 * 60_000);
  assert.ok(n < 30, `asked ${n} times in 5 minutes`);
});

for (const [tabs, ms] of [[1, 8000], [2, 2000], [2, 11_000]])
  await test(`1: every save takes ${ms / 1000} s, with ${tabs} tab${tabs > 1 ? "s" : ""} open: every change is saved, and it comes to rest`, async (w) => {
    const [t, u] = [await begin(w), tabs > 1 ? await Tab.open(w.ann) : null];
    await run(1000);
    let n = 0;
    net.fate = (path, o) => (n++, isSave(path, o.method === "POST") ? { down: ms } : {});
    t.put("stripe");
    await run(3000); // the first is on its way
    (u ?? t).put("npm");
    await run(2000);
    t.put("slack");
    await run(90_000);
    assert.deepEqual([w.S.list("o1"), names(t), t.line, u?.line ?? ""], ["My wall[github,stripe,npm,slack]", "My wall[github,stripe,npm,slack]", "", ""]);
    assert.ok(n < 20, `asked ${n} times`);
    const before = n;
    await run(60 * 60_000);
    assert.ok(n - before < 12 * 3 * tabs, `asked ${n - before} times in the hour after`); // a look every 5 minutes
  });

await test("1: two tabs with a few walls to save, 6 s each: they do not take the turn from one another at every step", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  net.fate = (path, o) => (isSave(path, o.method === "POST") ? { down: 6100 } : {});
  // The server takes the space off, so to send this once more after a late answer is a change again.
  t.do((t) => t.walls.change((s) => t.walls.rename(s, s.walls[0].id, "Mine ")));
  await run(3000);
  for (const [i, tab] of [t, u].entries()) {
    tab.add(`W${i}`, { ids: ["npm"] });
    await run(2000);
  }
  await run(2 * 60_000);
  assert.equal(w.S.list("o1"), "Mine[github] W0[npm] W1[npm]");
  assert.deepEqual([t.line, u.line], ["", ""]);
});

for (const signUp of ["closed", "open"])
  await test(`1: a tab wakes whose turn was taken for a sign-out, sign-up ${signUp}: it does not go on showing the last person's walls`, async (w) => {
    if (signUp === "open") process.env.NEXT_PUBLIC_SIGNUP = "open";
    const [t, u] = [await begin(w), await Tab.open(w.ann)];
    delete process.env.NEXT_PUBLIC_SIGNUP;
    await run(1000);
    t.put("stripe");
    await run(1070); // the answer to t's save is on its way
    t.asleep = true;
    let left = false;
    void u.do((u) => u.leave.signOut(() => (left = true)));
    await run(20_000);
    assert.ok(left);
    t.wake();
    for (let ms = 0; ms < 40_000; ms += ms < 500 ? 10 : 500) {
      await run(ms < 500 ? 10 : 500);
      assert.equal(t.do((t) => t.walls.copyShown()), null, `${ms} ms after`);
      if (ms > 300) assert.equal(t.do((t) => t.walls.whoIsHere()), null, `${ms} ms after`);
    }
  });

await test("1: storage takes nothing at all: walls still show, and are sent", async (w) => {
  w.ann.room = 0;
  const t = await Tab.open(w.ann);
  await run(1000);
  t.put("npm");
  await run(3000);
  assert.match(w.S.list("o1"), /npm/);
  let left = false;
  void t.do((t) => t.leave.signOut(() => (left = true)));
  await run(3000);
  assert.ok(left);
});

await test("the server cannot be reached several times in a row: it is asked again until it can", async (w) => {
  const t = await begin(w);
  w.lose((path) => path === "/api/me", { lost: "up" });
  t.show(true);
  await run(100_000);
  void t.do((t) => t.leave.openOrganization("o2", () => {}));
  await run(5000);
  online();
  await run(35_000);
  assert.match(names(t)!, /^My wall\[github,vercel/);
});

await test("2: what was asked for one person is not shown to the next", async (w) => {
  const [mine, orgs] = ["/api/whose", "/api/organizations"];
  const asBob = (b: Browser) => w.S.signIn(b, "bob", "o1");
  const signedOut = (b: Browser) => (b.cookie = null);
  for (const steps of [[asBob], [signedOut, asBob]]) {
    w.S.signIn(w.ann, "ann", "o1");
    const t = await Tab.open(w.ann);
    await run(1000);
    net.fate = (path) => (path === mine ? { down: 6000 } : {});
    const [invited, belongs, me] = [t.shows(mine), t.shows(orgs), t.shows("/api/me")];
    await run(500);
    assert.equal((belongs() as { organizations: unknown[] }).organizations.length, 2);
    for (const step of steps) {
      online();
      step(w.ann);
      void t.do((t) => t.answers.ask("/api/me"));
      for (let ms = 0; ms < 1000; ms += 10) {
        await run(10);
        const [now, list] = [me() as { user: { id: string } } | null, belongs() as { organizations: unknown[] } | null | undefined];
        assert.ok(now?.user.id === "ann" || list?.organizations.length !== 2, `ann's organizations are shown to ${now?.user.id}`);
      }
    }
    const seen = () => [(invited() as { by?: string } | undefined)?.by, (belongs() as { organizations: unknown[] }).organizations.length];
    assert.deepEqual(seen(), ["bob", 1]);
    await run(10_000);
    assert.deepEqual(seen(), ["bob", 1], "nor when the late answer comes");
    t.close(true);
  }
});

await test("4: another organization is open: the list of them is asked for again", async (w) => {
  const t = await begin(w);
  const list = t.shows("/api/organizations");
  await run(500);
  const open = () => (list() as { organizations: { id: string; active: boolean }[] }).organizations.find((o) => o.active)?.id;
  assert.equal(open(), "o1");
  w.S.sqlite.exec("UPDATE session SET active_organization_id = 'o2' WHERE user_id = 'ann'");
  t.show(true);
  await run(1000);
  assert.equal(open(), "o2");
});

await test("3: signing out from a tab that knows of another organization than the one with unsaved changes: they are named", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  net.fate = (path, _, tab) => (tab === u && path === "/api/me" ? { lost: "500" } : {});
  void t.do((t) => t.leave.openOrganization("o2"));
  await run(2000);
  w.lose(isSave, { lost: "500" });
  t.put("stripe");
  await run(2000);
  let left = false;
  void u.do((t) => t.leave.signOut(() => (left = true)));
  await run(3000);
  assert.match(said(u), /^Changes to “My wall” are not saved yet/);
  assert.ok(!left);
  online();
  await run(60_000);
  assert.match(w.S.list("o2"), /stripe/);
});

await test("3: signing out after a sign-out that was broken off: what is not saved is sent, or named", async (w) => {
  for (const works of [true, false]) {
    const t = await begin(w);
    w.lose(isSave, { lost: "500" });
    t.put("stripe");
    await run(2000);
    t.close(true);
    const copy = JSON.parse(w.ann.store.get(COPY)!);
    w.ann.store.set(COPY, JSON.stringify({ ...copy, leaving: Date.now() + 50_000 }));
    if (works) online();
    const u = await Tab.open(w.ann);
    await run(1000);
    let left = false;
    void u.do((t) => t.leave.signOut(() => (left = true)));
    await run(3000);
    assert.equal(left, works);
    if (works) assert.match(w.S.list("o1"), /stripe/);
    else assert.match(said(u), /^Changes to “My wall” are not saved yet/);
    if (works) {
      w.S.signIn(w.ann, "ann", "o1");
      w.S.sqlite.exec("DELETE FROM wall");
    }
    u.close(true);
  }
});

await test("3: the server says that nobody is signed in while a sign-out waits for its turn: what is not saved is named", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { down: 3000, lost: "up" });
  t.put("stripe");
  await run(1500);
  let left = false;
  void t.do((t) => t.leave.signOut(() => (left = true)));
  w.ann.cookie = null;
  void t.do((t) => t.answers.ask("/api/me"));
  await run(1000);
  assert.equal(t.do((t) => t.walls.whoIsHere()), null);
  await run(20_000);
  assert.match(said(t), /“My wall”.* not saved/);
  assert.ok(!left && !w.ann.store.has(COPY));
});

for (const sleeps of ["waiting for its turn", "sending what is not saved"])
  await test(`3: a tab wakes that was about to open another organization, ${sleeps}, and the next person is here: their changes are not lost`, async (w) => {
    const [t, u] = [await begin(w), await Tab.open(w.ann)];
    await run(1000);
    const waits = sleeps.startsWith("waiting");
    net.fate = (path) => (isSave(path, true) ? { down: 3000, ...(!waits && { lost: "up" }) } : {});
    t.put("npm");
    await run(waits ? 1500 : 9000); // t is sending, and u waits for its turn; or both have tried, in vain
    void u.do((u) => u.leave.openOrganization("o1", () => {}));
    await run(waits ? 10 : 1000);
    u.asleep = true;
    await run(10_000);
    t.close(true);
    w.S.signIn(w.ann, "bob", "o1");
    online();
    const v = await Tab.open(w.ann);
    await run(6000);
    w.lose(isSave, { lost: "up" });
    v.put("stripe");
    await run(1500);
    u.wake();
    await run(3000);
    online();
    await run(60_000);
    assert.match(w.S.list("o1"), /stripe/);
  });

await test("4: leaving an organization goes by whose walls are here, not by a list that is old", async (w) => {
  const t = await begin(w);
  w.lose(isSave, { lost: "up" });
  t.put("stripe");
  await run(2000);
  const leave = async (id: string, active: boolean) => {
    let taken = false;
    const r = t.do((t) => t.leave.leaveFrom(null, async () => ((taken = true), { ok: true, status: 200, data: {} }), { id, name: id, role: "owner", people: 2, active }));
    await run(3000);
    return [taken, (await r).data.error];
  };
  assert.deepEqual(await leave("o2", true), [true, undefined]);
  assert.match(names(t)!, /stripe/, "still here");
  assert.deepEqual(await leave("o1", false), [false, "unsaved"]);
});

await test("2: signed out in one tab and somebody else signed in: another tab does not show the last person again", async (w) => {
  const [t, u] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  void t.do((t) => t.leave.signOut(() => {}));
  await run(2000);
  t.close();
  w.S.signIn(w.ann, "bob", "o1");
  for (let ms = 0; ms < 3000; ms += 50) {
    await run(50);
    const here = u.do((u) => u.walls.whoIsHere());
    assert.ok(!here || here === "unsaid" || here.who === "bob", `${JSON.stringify(here)} after ${ms} ms`);
  }
  assert.equal(names(u), "My wall[github]");
});

for (const [then, next] of [["", false], [", and somebody else in, while this tab slept", true]] as const)
  await test(`2: with sign-up open, signed out in another tab${then}: a settings page drops what it was told, and asks who is here`, async (w) => {
    process.env.NEXT_PUBLIC_SIGNUP = "open";
    const [t, u] = [await Tab.open(w.ann, false), await Tab.open(w.ann)];
    delete process.env.NEXT_PUBLIC_SIGNUP;
    const [me, orgs, mine] = [t.shows("/api/me"), t.shows("/api/organizations"), t.shows("/api/whose")];
    await run(1000);
    assert.equal((mine() as { by: string }).by, "ann");
    net.fate = (path, _, tab) => (tab === t && path === "/api/me" ? { down: 3000 } : {});
    void t.do((t) => t.answers.ask("/api/me")); // on its way when they sign out
    await run(500);
    online();
    if (next) t.asleep = true;
    void u.do((u) => u.leave.signOut(() => {}));
    await run(1000);
    u.close();
    if (next) {
      w.S.signIn(w.ann, "bob", "o1");
      await run(1000);
      t.wake();
      await run(500);
    }
    for (let s = 0; s < 10; s++) {
      assert.deepEqual([(me() as { user: { id: string } } | null)?.user.id, orgs(), mine()], [next ? "bob" : undefined, undefined, undefined], `${s} s later`);
      await run(1000);
    }
    assert.equal(w.ann.store.get("statuswire:used-sign-in"), next ? "1" : undefined, "and leaves the hint alone");
  });

for (const [title, bare] of [["before its walls had come", true], ["and an organization opened meanwhile", false]] as const)
  await test(`3: a sign-out is slow, ${title}, and a wall is changed before it is done: it is named to them, and is not there for the next person`, async (w) => {
    if (!bare) (await begin(w)).close();
    net.fate = (path, _, tab) => (path.includes("sign-out") ? { up: 20_000 } : path.endsWith("/walls") && tab === t ? { down: 9000 } : {});
    let after = 0;
    const t: Tab = await Tab.open(w.ann);
    await run(1000);
    void t.do((t) => t.leave.signOut(() => after++));
    await run(6000);
    const u = await Tab.open(w.ann);
    if (!bare) void u.do((u) => u.leave.openOrganization("o1", () => {}));
    await run(8000);
    assert.ok(names(u), "the pages are back");
    net.fate = (path, o) => (isSave(path, o.method === "POST") ? { lost: "500" } : {});
    u.put("stripe");
    await run(14_000);
    assert.match(said(t), /My wall” were not saved. You are signed out here/);
    assert.ok(!w.ann.store.has(COPY));
    assert.equal(after, 0, "the page is not loaded again under the message");
    t.do(() => t.toasts[0].onClose!());
    assert.equal(after, 1);
  });

for (const when of ["asking who is here", "sending what is not saved"])
  await test(`3: somebody else signs in while a way out is ${when}: it is not taken, and their changes are kept`, async (w) => {
    const asking = when.startsWith("asking");
    const t = await begin(w);
    if (asking) t.close(true);
    const u = await Tab.open(w.ann, !asking); // asking: on a page without walls, which has not asked who is here
    await run(1000);
    if (!asking) {
      w.lose(isSave, { lost: "up" });
      u.put("npm");
      await run(1500);
    }
    net.fate = (path, _, tab) => (tab === u && (asking ? path === "/api/me" : isSave(path, true)) ? { down: 14_000 } : {});
    let taken = false;
    const r = u.do((u) => u.sync.leaving(async () => ((taken = true), { ok: true, status: 200, data: {} })));
    await run(100);
    if (!asking) t.close(true);
    w.S.signIn(w.ann, "bob", "o1");
    const v = await Tab.open(w.ann);
    await run(8000);
    net.fate = (path, o, tab) => (tab === v && isSave(path, o.method === "POST") ? { lost: "up" } : {});
    v.put("stripe");
    await run(10_000);
    assert.deepEqual([taken, (await r).data.error], [false, "offline"]);
    if (asking) assert.equal(u.do((u) => u.walls.whoIsHere()), undefined, "a late answer says nothing about who is here");
    assert.match(names(v)!, /stripe/);
    online();
    await run(60_000);
    assert.match(w.S.list("o1"), /stripe/);
  });

await test("3: a slow sign-out with another tab open can be finished", async (w) => {
  const [t] = [await begin(w), await Tab.open(w.ann)];
  await run(1000);
  net.fate = (path, o) => (isSave(path, o.method === "POST") || path.includes("sign-out") ? { down: 8000 } : {});
  let [left, presses] = [false, 0];
  t.put("stripe");
  await run(200);
  for (; !left && presses < 5; presses++) {
    let answered = false;
    void t.do((t) => t.leave.signOut(() => (left = true))).then(() => (answered = true));
    for (let s = 0; s < 60 && !answered; s++) await run(1000);
    assert.ok(answered);
  }
  assert.ok(left && presses <= 2, `${presses} presses`);
  assert.ok(!w.ann.store.has(COPY));
  assert.match(w.S.list("o1"), /stripe/);
});

await test("3: what was accepted in a dialog does not count when it is opened again", async (w) => {
  const t = await begin(w);
  let taken = 0;
  const press = async (shown: Answer | null) => {
    const r = t.do((t) => t.leave.leaveFrom(shown, async () => (taken++, { ok: true, status: 200, data: {} })));
    await run(3000);
    return r;
  };
  w.lose(isSave, { lost: "500" });
  t.put("stripe");
  const warned = await press(null);
  assert.equal(warned.data.error, "unsaved");
  // Cancelled, and saved after all.
  online();
  await run(60_000);
  assert.match(w.S.list("o1"), /stripe/);
  w.lose(isSave, { lost: "500" });
  t.put("npm");
  const again = await press(null);
  assert.deepEqual([taken, again.data.names], [0, warned.data.names]);
  assert.match(names(t)!, /npm/);
  await press(again);
  assert.equal(taken, 1, "the same dialog, pressed once more");
});

for (const [title, first] of [["a second way out that fails does not end the hiding of the first", true], ["nor does one that began before it"]] as const)
  await test(`5: ${title}`, async (w) => {
    const [t, u] = [await begin(w), await Tab.open(w.ann)];
    await run(1000);
    net.fate = (path) => (path.includes("sign-out") ? { up: 12_000 } : path.includes("/open") ? { down: first ? 50 : 8000, lost: "500" } : {});
    let left = false;
    const out = () => void t.do((t) => t.leave.signOut(() => (left = true)));
    const open = () => void u.do((t) => t.leave.openOrganization("o2"));
    for (const go of first ? [out, open] : [open, out]) {
      go();
      await run(1000);
    }
    for (let s = 0; s < 14; s++) {
      if (!left) assert.equal(names(u), null, `${s} s later`);
      await run(1000);
    }
    await run(20_000);
    assert.ok(left && !w.ann.store.has(COPY));
  });

await test("6: a copy that says two things of one wall, or has a request without an id, is not used", async (w) => {
  const good = (more: object) => copyOf({ saved: { x: { id: "s", version: 1, name: "X", contents: { ids: [], custom: [] } } }, ...more });
  const sent = (request?: unknown, id = "y") => ({ sent: { [id]: { name: "Y", contents: { ids: [], custom: [] }, request } } });
  const t = await Tab.open(w.ann, false);
  const used = (copy: string) => (w.ann.store.set(COPY, copy), t.do((t) => t.walls.storedCopy() !== null));
  assert.deepEqual([{}, { gone: ["y"] }, sent("r"), { gone: ["x"] }, sent(""), sent(5), sent(), sent(undefined, "constructor")].map(good).map(used), [true, true, true, false, false, false, false, false]);
});

// ---------- everything at once ----------

async function everything(seed: number) {
  let x = seed * 7919 + 1;
  const R = () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(list: T[]) => list[Math.floor(R() * list.length)];
  const S = (net.server = makeServer());
  S.organization("o1", "Acme", { ann: "owner", bob: "member" });
  S.organization("o2", "Beta", { ann: "admin", bob: "owner" });
  // Their own computers, and one that both use.
  const [ann, bob, shared] = [new Browser("ann"), new Browser("bob"), new Browser("shared")];
  const all = [ann, bob, shared];
  const who = (b: Browser) => (S.sqlite.prepare("SELECT user_id AS who FROM session WHERE id = ?").get(b.cookie) as { who: string } | undefined)?.who ?? null;
  // Whose walls it may show: nobody's once it has said that they are signed out. Unknown (undefined) from when somebody
  // signs in after a session that ended without it having been told, until it says so the next time.
  const may = new Map<Browser, string | null | undefined>(all.map((b) => [b, null]));
  const signIn = (b: Browser, p: string) => (may.set(b, may.get(b) === null ? p : undefined), S.signIn(b, p, pick(["o1", "o2"])));
  signIn(ann, "ann");
  signIn(bob, "bob");
  signIn(shared, "ann");
  let bad = 0.25;
  // Some answers take longer than another tab waits for its turn (5 s), some longer than anyone waits for an answer (15 s).
  const slow = () => (bad && R() < 0.07 ? 4000 + R() * 16_000 : R() * 300);
  // In half of the runs every save takes long, to the end: longer than a page waits to send the next, or another tab for its turn.
  const saving = pick([0, 0, 0, 2000, 6000, 9000]);
  net.fate = (path, o) => ({ up: slow(), down: slow() + (isSave(path, o.method === "POST") ? saving : 0), ...(R() < bad && { lost: pick(["up", "down", "down", "500", "body"]) }) });

  // Every service, wall mark and name that is made is made once, so what is on the server says whose it is and from where.
  type Made = { by: string; org: string; b: Browser; mark: string };
  const made = new Map<string, Made>();
  const removed = new Map<string, Browser>();
  const [deleted, excused] = [new Set<string>(), new Set<string>()];
  // Names, and the parts chosen of a service, each set only by the browser that made the wall or added the service.
  const last = new Map<string, { b: Browser; is: string; there: () => string | undefined }>();
  const wallOf = (mark: string) => ["o1", "o2"].flatMap((o) => S.walls(o)).find((w) => w.contents.ids.includes(mark));
  const problems: string[] = [];
  const onServer = () => new Set(["o1", "o2"].flatMap((o) => S.walls(o).flatMap((w) => w.contents.ids)));
  let k = 0;
  const act = (t: Tab, b: Browser) => {
    const [page, org] = t.do((t) => [t.walls.loadWalls()?.walls, t.walls.copyShown()?.org.id]);
    if (!page?.length || !org) return;
    const w = pick(page);
    const mark = w.ids.find((s) => s.startsWith("m-"));
    const is = { by: t.do((t) => t.walls.copyShown()!.who), org, b };
    const make = (s: string, mark: string) => {
      made.set(s, { ...is, mark });
      if (is.by !== who(b)) excused.add(s); // the page has not noticed yet that somebody else is here
    };
    const op = R();
    if (op < 0.2 || !mark) {
      const m = `m-${++k}`;
      make(m, m);
      t.add(`W${k}`, { ids: [m] });
    } else if (op < 0.6) {
      const s = `s-${++k}`;
      make(s, mark);
      t.put(s, true, w.id);
    } else if (op < 0.68) {
      const s = w.ids.find((q) => made.get(q)?.b === b && q.startsWith("s-"));
      const parts = R() < 0.3 ? [] : [`p${++k}`];
      if (!s) return;
      if (removed.has(s)) excused.add(s);
      t.do((t) => void t.store.changeWall(w.id, (c) => ({ ...c, pins: { ...c.pins, [s]: parts } })));
      if (is.by !== who(b)) return void last.delete(s);
      last.set(s, { b, is: `${parts}`, there: () => (wallOf(s) ? `${wallOf(s)!.contents.pins?.[s] ?? []}` : undefined) });
    } else if (op < 0.78) {
      const s = w.ids.find((q) => q.startsWith("s-"));
      if (s) {
        t.put(s, false, w.id);
        removed.set(s, b);
        // Its maker may not know yet that it arrived, so it cannot tell this from never having arrived, and adds it again. Or
        // they are choosing its parts, which is a change to the same thing: the last one wins.
        const maker = made.get(s)!.b;
        const theirs = maker !== b && maker.store.get(COPY);
        if (is.by !== who(b) || (theirs && unsentNames(JSON.parse(theirs)).length)) excused.add(s);
      }
    } else if (op < 0.86) {
      if (made.get(mark)?.b !== b) return;
      t.do((t) => void t.walls.change((s) => t.walls.rename(s, w.id, `N${++k} `)));
      if (is.by !== who(b)) return void last.delete(mark);
      last.set(mark, { b, is: `N${k}`, there: () => wallOf(mark)?.name });
    } else if (op < 0.93) t.do((t) => void t.store.changeWall(w.id, (c) => ({ ...c, order: c.ids.toSorted(() => R() - 0.5) })));
    else {
      t.do((t) => void t.walls.change((s) => t.walls.remove(s, w.id, t.walls.newId())));
      deleted.add(mark);
    }
  };
  // What is lost when someone else sits down or the person goes on after being told: changes made in that browser and
  // not on the server yet.
  const excuse = (b: Browser) => {
    const there = onServer();
    for (const [s, m] of made) if (m.b === b && !there.has(s)) excused.add(s);
    for (const [s, by] of removed) if (by === b && there.has(s)) excused.add(s);
    for (const [s, x] of last) if (x.b === b && x.there() !== x.is) last.delete(s);
  };
  // Said not to be saved: not lost without a word.
  const told = () => {
    for (const b of all) {
      const said = b.told.splice(0);
      if (said.some((x) => /were not saved/.test(x.title))) excuse(b);
      for (const x of said) x.onClose?.();
    }
  };
  const look = () => {
    for (const b of all)
      for (const t of b.tabs.filter((t) => !t.asleep)) {
        const c = t.do((t) => t.walls.copyShown());
        if (b.store.has(COPY) && !t.do((t) => t.walls.readCopy())) problems.push(`${b.name} cannot read its copy: ${b.store.get(COPY)}`);
        if (c && may.get(b) !== undefined && c.who !== may.get(b)) problems.push(`${b.name} shows ${c.who}'s walls to ${may.get(b)}`);
        for (const s of c?.walls.flatMap((w) => w.ids) ?? []) if (made.has(s) && made.get(s)!.org !== c!.org.id) problems.push(`${b.name} shows ${s} in ${c!.org.id}`);
      }
  };
  for (let i = 0; i < 60; i++) {
    const b = pick(all);
    if (!who(b) && R() < 0.4) {
      excuse(b);
      signIn(b, pick(["ann", "bob"]));
      await Tab.open(b);
    }
    if (!b.tabs.length || (b.tabs.length < 2 && R() < 0.15)) await Tab.open(b);
    const t = pick(b.tabs);
    const op = R();
    if (op < 0.7) {
      if (!t.asleep) act(t, b);
    } else if (op < 0.76) t.close(R() < 0.5);
    else if (op < 0.82) t.show(t.visibilityState === "hidden");
    else if (op < 0.86) {
      if (t.asleep) t.wake();
      else t.asleep = b.tabs.length > 1;
    } else if (op < 0.93) void t.do((t) => t.leave.openOrganization(pick(["o1", "o2"]), () => {}));
    else if (op < 0.96 && t.toasts.some((x) => x.actionProps)) {
      excuse(b);
      const yes = t.toasts.findLast((x) => x.actionProps)!;
      t.do(() => yes.actionProps!.onClick());
    } else if (op < 0.98)
      void t.do((t) =>
        t.leave.signOut(() => {
          b.cookie = null;
          const sure = may.get(b) !== undefined;
          may.set(b, null);
          if (sure && b.store.has(COPY)) problems.push(`${b.name} keeps a copy after signing out`);
          t.close(true); // the page loads again
          void Tab.open(b);
        }, () => {}),
      );
    else if (b === shared) {
      // The next person, without a sign-out: the last one's session ran out.
      excuse(b);
      signIn(b, who(b) === "ann" ? "bob" : "ann");
    }
    for (let left = R() < 0.3 ? 30 : R() * 4000; left > 0; left -= 500) {
      await run(Math.min(left, 500));
      look();
    }
    told();
  }

  bad = 0;
  for (const b of all) {
    if (!b.tabs.length) await Tab.open(b);
    for (const t of b.tabs) {
      if (t.asleep) t.wake();
      t.show(true);
    }
  }
  await run(12 * 60_000);
  // A page that was told they are signed out, before they signed in again, shows "Sign in" until it is loaded again.
  for (const b of all)
    for (const t of b.tabs.filter((t) => who(b) && t.do((t) => t.walls.whoIsHere()) === null)) {
      t.close();
      await Tab.open(b);
    }
  await run(5000);
  told();
  look();

  const there = onServer();
  for (const b of all)
    for (const t of b.tabs) {
      const c = t.do((t) => t.walls.copyShown());
      if (!who(b)) {
        if (c || b.store.has(COPY)) problems.push(`${b.name} is signed out and has a copy`);
      } else if (!c) problems.push(`${b.name} shows no walls`);
      else {
        if (c.who !== who(b)) problems.push(`${b.name} shows ${c.who}'s copy`);
        if (unsentNames(c).length) problems.push(`${b.name} has not sent ${unsentNames(c)}: ${t.line}`);
        const [mine, theirs] = [c.walls, S.walls(c.org.id)].map((l) => l.map((w) => `${w.name.trim()}[${("contents" in w ? (w.contents as { ids: string[] }) : w).ids}]`).join(" "));
        if (theirs && mine !== theirs) problems.push(`${b.name} has ${mine}, the server ${theirs}`);
      }
    }
  for (const org of ["o1", "o2"]) {
    const marks = S.walls(org).flatMap((w) => w.contents.ids.filter((s) => s.startsWith("m-")));
    // One that was deleted while two others were changing it is kept by both of them, each as a new wall.
    const twice = marks.filter((m, i) => marks.indexOf(m) !== i && !deleted.has(m));
    if (twice.length) problems.push(`twice in ${org}: ${twice}`);
    for (const s of S.walls(org).flatMap((w) => w.contents.ids)) if (made.has(s) && made.get(s)!.org !== org) problems.push(`${s} was made in ${made.get(s)!.org} and is in ${org}`);
  }
  for (const s of removed.keys()) if (there.has(s) && !deleted.has(made.get(s)!.mark) && !excused.has(s)) problems.push(`${s} was taken off and is there`);
  for (const [s, m] of made) if (!there.has(s) && !removed.has(s) && !deleted.has(m.mark) && !excused.has(s) && !excused.has(m.mark)) problems.push(`${s} is lost`);
  for (const [s, x] of last) {
    const mark = made.get(s)?.mark ?? s;
    if (![s, mark].some((q) => removed.has(q) || deleted.has(q) || excused.has(q)) && x.there() !== x.is) problems.push(`${s} is ${x.there()} and was last made ${x.is}`);
  }
  // Every change that was taken: by the person it names, and nothing in it that is new there was made by anyone else.
  const seen = new Set<string>();
  for (const { by, path, body } of S.taken) {
    if (by !== body.userId) problems.push(`a change of ${body.userId}'s was saved as ${by}`);
    for (const s of body.contents?.ids ?? []) {
      if (!seen.has(s) && made.has(s) && (made.get(s)!.by !== by || !path.includes(`/${made.get(s)!.org}/`))) problems.push(`${s} of ${made.get(s)!.by} in ${made.get(s)!.org} was sent by ${by} to ${path}`);
      seen.add(s);
    }
  }
  problems.push(...unhandled.splice(0).map((e) => String((e as Error)?.stack ?? e)));
  for (const b of all) for (const t of [...b.tabs]) t.close(true);
  return { problems, saves: S.taken.length };
}

const [from, runs] = [Number(process.argv[2] ?? Math.floor(performance.timeOrigin) % 1_000_000), Number(process.argv[3] ?? 40)];
let saves = 0;
if (!only)
  for (let seed = from; seed < from + runs; seed++) {
    const r = await everything(seed);
    saves += r.saves;
    if (!r.problems.length) continue;
    failures.push(`seed ${seed}`);
    console.log(`FAILED seed ${seed}\n  ${[...new Set(r.problems)].slice(0, 6).join("\n  ")}`);
  }
if (failures.length) {
  console.log(`${failures.length} failed`);
  process.exit(1);
}
console.log(`walls in step: ok (${runs} random runs from seed ${from}, ${saves} changes saved)`);
process.exit(0);
