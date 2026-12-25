// Saved walls, end to end on one runtime (RUNTIME=node or worker): who may read and change them, two people saving at
// once, the limits, what a wall may hold, and that they go when their organization goes. Needs no browser and no sign-in
// stub. The table in organizations.test.ts holds these routes too; it fails if one is missing there.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { POPULAR } from "../../lib/feeds.ts";
import type { Saved } from "../../lib/walls.ts";
import { LIMITS } from "../../server/limits.ts";
import { makeOrganizations } from "../../server/organizations.ts";
import * as schema from "../../server/schema.ts";
import { call, freshIp, logSince, portOffset, type Reply, type Runtime, SECRET, type Server, signIn, start } from "./harness.ts";

const runtime = (process.env.RUNTIME ?? "node") as Runtime;
const port = (runtime === "node" ? 3770 : 3775) + portOffset;

let s: Server;
before(async () => {
  s = await start(runtime, "walls", port, { MODE: "accounts", SIGNUP: "open", BETTER_AUTH_SECRET: SECRET, MAIL: "console", EMAIL_DAILY_BUDGET: "5000" });
});
after(() => s?.stop());

const run = (q: string, ...a: unknown[]) => s.db().prepare(q).run(...a);
const one = <T>(q: string, ...a: unknown[]) => s.db().prepare(q).get(...a) as T;
const n = (q: string, ...a: unknown[]) => one<{ n: number }>(q, ...a).n;

type Who = { id: string; cookie: string };
let seq = 0;
async function person(what: string): Promise<Who> {
  const email = `${what}-${++seq}@example.com`;
  const cookie = await signIn(s, email);
  return { id: one<{ id: string }>("select id from user where email = ?", email).id, cookie };
}
const people = (...what: string[]) => Promise.all(what.map(person));
function putOrg(members: Record<string, string>) {
  const id = crypto.randomUUID();
  run("insert into organization (id, name, slug, created_at) values (?, 'Fixture', ?, ?)", id, crypto.randomUUID(), Date.now());
  for (const [userId, role] of Object.entries(members)) run("insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, ?, ?)", crypto.randomUUID(), id, userId, role, Date.now());
  return id;
}

// Every name, feed name and feed address used here holds this word, so that the last test can look for it in the log.
const PRIVATE = "walrus";
const feed = (path = "feed", more: object = {}) => {
  const url = `https://status.${PRIVATE}.example/${path}?key=${PRIVATE}`;
  return { id: `custom:${url}`, name: `${PRIVATE} feed`, url, page: `https://status.${PRIVATE}.example`, category: "Custom", ...more };
};
const SAVED: Saved = { ids: ["github", "slack"], custom: [feed()], pins: { github: ["Actions", "API Requests"] }, order: ["slack", feed().id, "github"] };

const at = (org: string, rest = "") => `/api/organizations/${org}/walls${rest}`;
type Wall = { id: string; name: string; contents: Saved; version: number };
const ask = (path: string, who?: Who, body?: unknown) => call(s, path, { ip: freshIp(), cookie: who?.cookie, body });
const list = async (who: Who, org: string) => (await ask(at(org), who)).body.walls as Wall[];
const userId = (who?: Who) => who?.id ?? "nobody";
const create = (who: Who | undefined, org: string, contents: unknown = SAVED, name: unknown = PRIVATE, request: string = crypto.randomUUID()) => ask(at(org), who, { userId: userId(who), request, name, contents });
const save = (who: Who | undefined, org: string, id: string, body: object) => ask(at(org, `/${id}/save`), who, { userId: userId(who), ...body });
const remove = (who: Who | undefined, org: string, id: string) => ask(at(org, `/${id}/delete`), who, { userId: userId(who) });
async function made(who: Who, org: string, contents: unknown = SAVED, name?: string) {
  const r = await create(who, org, contents, name);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return String(r.body.id);
}
const row = (id: string) => one<Record<string, unknown> | undefined>("select * from wall where id = ?", id);
// Walls put straight in the database until the organization has this many.
function fill(org: string, to: number) {
  for (let i = count(org); i < to; i++) run("insert into wall (id, organization_id, name, contents, version, created_at, updated_at) values (?, ?, 'x', ?, 1, 0, 0)", crypto.randomUUID(), org, JSON.stringify(SAVED));
}
const count = (org: string) => n("select count(*) as n from wall where organization_id = ?", org);
const requests = (org: string) => n("select count(*) as n from wall_request where organization_id = ?", org);
const said = (r: Reply) => [r.status, r.body.error];

describe(`saved walls on ${runtime}`, () => {
  describe("who may do what", () => {
    test("every role reads; Owner, Admin and Member change; a Viewer, an outsider and someone signed out do not", async () => {
      const [owner, admin, member, viewer, outsider] = await people("owner", "admin", "member", "viewer", "outsider");
      const org = putOrg({ [owner.id]: "owner", [admin.id]: "admin", [member.id]: "member", [viewer.id]: "viewer" });
      const id = await made(owner, org);
      for (const [who, read, write] of [[owner, 200, 200], [admin, 200, 200], [member, 200, 200], [viewer, 200, 403], [outsider, 404, 404], [undefined, 401, 401]] as const) {
        const got = await ask(at(org), who);
        assert.equal(got.status, read);
        if (read === 200) assert.deepEqual((got.body.walls as Wall[]).map((w) => [w.id, w.name, w.contents]), [[id, PRIVATE, SAVED]]);
        else assert.equal(got.body.walls, undefined);
        // The Owner's wall, saved and then a wall of this person's own deleted; what is refused changes nothing.
        const before = row(id);
        const version = before!.version as number;
        const saved = await save(who, org, id, { version, contents: SAVED });
        assert.equal(saved.status, write);
        if (write === 200) assert.deepEqual([saved.body, row(id)!.version], [{ ok: true, name: PRIVATE, version: version + 1 }, version + 1]);
        else assert.deepEqual(row(id), before);
        const added = await create(who, org);
        assert.equal(added.status, write);
        assert.equal(count(org), write === 200 ? 2 : 1);
        const gone = await remove(who, org, write === 200 ? String(added.body.id) : id);
        assert.equal(gone.status, write);
        if (write === 403) for (const r of [saved, added, gone]) assert.equal(r.body.error, "not_allowed");
        assert.equal(count(org), 1);
      }
    });

    test("another organization's walls are not found, by its id or under one's own, and it does not show that they exist", async () => {
      const [a, b] = await people("ids-a", "ids-b");
      const [orgA, orgB] = [putOrg({ [a.id]: "owner" }), putOrg({ [b.id]: "owner" })];
      const theirs = await made(b, orgB);
      const before = row(theirs);
      const nowhere = crypto.randomUUID();
      const tries: ((org: string, id: string) => Promise<Reply>)[] = [(org, id) => save(a, org, id, { version: 1, contents: { ids: [], custom: [] } }), (org, id) => save(a, org, id, { version: 7, name: "Taken" }), (org, id) => remove(a, org, id)];
      for (const attempt of tries)
        for (const [org, id] of [[orgB, theirs], [orgA, theirs], [orgB, "0000000000"], [orgA, "0000000000"], [nowhere, theirs]]) {
          const r = await attempt(org, id);
          assert.deepEqual([r.status, r.body], [404, { error: "not_found" }]);
        }
      for (const org of [orgB, nowhere])
        for (const r of [await ask(at(org), a), await create(a, org)]) assert.deepEqual([r.status, r.body], [404, { error: "not_found" }]);
      assert.deepEqual(await list(a, orgA), []);
      assert.deepEqual(row(theirs), before);
      assert.equal(count(orgB), 1);
    });

    test("someone removed or banned has no way in; another site cannot send a change", async () => {
      const [owner, w, admin] = await people("out-owner", "out", "out-admin");
      const org = putOrg({ [owner.id]: "owner", [w.id]: "member" });
      const id = await made(w, org);
      const before = row(id);
      const all = async () => (await Promise.all([ask(at(org), w), create(w, org), save(w, org, id, { version: 1, name: "x" }), remove(w, org, id)])).map((r) => r.status);
      assert.equal((await call(s, at(org), { cookie: w.cookie, body: { userId: w.id, request: crypto.randomUUID(), name: "x", contents: SAVED }, origin: "https://evil.example" })).status, 403);
      run("delete from member where organization_id = ? and user_id = ?", org, w.id);
      assert.deepEqual(await all(), [404, 404, 404, 404]);
      run("insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, 'member', ?)", crypto.randomUUID(), org, w.id, Date.now());
      run("update user set role = 'admin' where id = ?", admin.id);
      assert.equal((await ask("/api/auth/admin/ban-user", admin, { userId: w.id })).status, 200);
      assert.deepEqual(await all(), [401, 401, 401, 401]);
      // The instance admin is not a member either.
      assert.equal((await ask(at(org), admin)).status, 404);
      run("update user set role = null where id = ?", admin.id);
      assert.deepEqual(row(id), before);
      assert.equal(count(org), 1);
    });

    test("a role lost, or a ban, between the check and what follows: nothing is written, someone out reads nothing, and nobody learns of a full organization", async () => {
      const w = await person("held");
      // The server's own code on this runtime's database file, called from here, to change something at that moment.
      const orm = drizzle(s.db(), { schema });
      const orgs = makeOrganizations({ db: orm as never, atomic: async (q: SQL[]) => orm.transaction((tx) => q.map((x) => tx.run(x).changes)) });
      for (const [change, reads] of [
        ["update member set role = 'viewer' where user_id = ?", true],
        ["delete from member where user_id = ?", false],
        ["update user set banned = 1 where id = ?", false],
      ] as const) {
        run("delete from organization where id in (select organization_id from member where user_id = ?)", w.id);
        const org = putOrg({ [w.id]: "member" });
        const id = await made(w, org);
        const e = await orgs.enter(w.id, org, "edit walls");
        assert.ok(e.ok);
        const before = row(id);
        run(change, w.id);
        for (const r of [await e.org.createWall(crypto.randomUUID(), "x", SAVED), await e.org.saveWall(id, 1, { name: "x" }), await e.org.deleteWall(id)]) {
          assert.equal(r.ok, false, change);
          assert.ok(!("wall" in r), "a lost role is not taken for somebody else's change");
        }
        assert.deepEqual(row(id), before);
        assert.deepEqual([count(org), requests(org)], [1, 1]);
        // Not found, and not an empty list, which a page could take for "every wall was deleted".
        const read = await e.org.walls();
        if (reads) assert.deepEqual(read.ok && read.walls.map((x) => x.id), [id]);
        else assert.deepEqual(read, { ok: false, status: 404, error: "not_found" }, change);
        fill(org, LIMITS.wallsPerOrganization);
        const full = await e.org.createWall(crypto.randomUUID(), "x", SAVED);
        assert.ok(!full.ok && full.error === "changed_meanwhile", change);
        run("update user set banned = 0 where id = ?", w.id);
      }
    });
  });

  describe("saving", () => {
    test("a wall comes back as it was sent, and its id stays the same", async () => {
      const w = await person("round");
      const org = putOrg({ [w.id]: "owner" });
      const odd = feed("später?q=%20&x=\u00e9", { name: `${PRIVATE} "quoted" \\ \u{1F9A7} \u0000 \ud800`, domain: "example.com", relay: true, health: false, via: "statuspage" });
      const walls: Saved[] = [
        SAVED,
        { ids: [], custom: [] },
        { ids: ["6sense"], custom: [odd as Saved["custom"][0]], pins: { github: ["API"], [odd.id]: ["Mail"], "6sense": ["Europe / Login", "constructor", "__proto__"] }, order: ["gone", odd.id, "6sense"] },
        // Every service there is, in an order of its own.
        { ids: POPULAR.map((p) => p.id), custom: [], order: POPULAR.map((p) => p.id).reverse() },
      ];
      for (const contents of walls) {
        const id = await made(w, org, contents, `  ${PRIVATE} \u{1F9A7}  `);
        assert.match(id, /^[0-9a-hjkmnp-tv-z]{10}$/);
        const find = async () => (await list(w, org)).find((x) => x.id === id)!;
        assert.deepEqual(await find(), { id, name: `${PRIVATE} \u{1F9A7}`, contents, version: 1 });
        // A name alone leaves the contents, and contents alone the name.
        assert.deepEqual((await save(w, org, id, { version: 1, name: ` ${PRIVATE} 2` })).body, { ok: true, name: `${PRIVATE} 2`, version: 2 });
        assert.deepEqual(await find(), { id, name: `${PRIVATE} 2`, contents, version: 2 });
        assert.deepEqual((await save(w, org, id, { version: 2, contents: SAVED })).body, { ok: true, name: `${PRIVATE} 2`, version: 3 });
        assert.deepEqual(await find(), { id, name: `${PRIVATE} 2`, contents: SAVED, version: 3 });
        assert.deepEqual((await save(w, org, id, { version: 3, name: PRIVATE, contents })).body, { ok: true, name: PRIVATE, version: 4 });
        assert.deepEqual(await find(), { id, name: PRIVATE, contents, version: 4 });
      }
      assert.equal(new Set((await list(w, org)).map((x) => x.id)).size, walls.length);
    });

    test("what is left of a service taken off is not kept: a removed feed's address is nowhere in the row", async () => {
      const w = await person("left");
      const org = putOrg({ [w.id]: "owner" });
      const [kept, gone] = [feed("kept"), feed(`gone?token=S3CRET-${crypto.randomUUID()}`)];
      // As the wall page leaves it: an empty list under the id, or (an older page) the parts, and a place in the order.
      const sent: Saved[] = [
        { ids: ["github"], custom: [kept], pins: { github: ["API"], slack: [], [kept.id]: ["Mail"], [gone.id]: [] }, order: [gone.id, "slack", kept.id, "github"] },
        { ids: ["github"], custom: [kept], pins: { github: ["API"], [kept.id]: ["Mail"], [gone.id]: ["Login"] }, order: ["slack", kept.id, gone.id, "github"] },
      ];
      const stored: Saved = { ids: ["github"], custom: [kept], pins: { github: ["API"], [kept.id]: ["Mail"] }, order: ["slack", kept.id, "github"] };
      const clean = (id: string) => {
        const text = JSON.stringify(row(id));
        assert.ok(text.includes("kept?key="), "the row was read");
        assert.ok(!text.includes("S3CRET") && !text.includes("gone?"), text);
        assert.deepEqual(JSON.parse(String(row(id)!.contents)), stored);
      };
      for (const contents of sent) {
        const id = await made(w, org, contents);
        clean(id);
        // And when the feed was on the wall, and is taken off by a save.
        await save(w, org, id, { version: 1, contents: { ...contents, custom: [kept, gone] } });
        assert.ok(JSON.stringify(row(id)).includes("S3CRET"));
        assert.equal((await save(w, org, id, { version: 2, contents })).status, 200);
        clean(id);
      }
      // Nothing left of either: the keys stay, empty, as they were sent.
      const id = await made(w, org, { ids: [], custom: [], pins: { [gone.id]: ["x"] }, order: [gone.id] });
      assert.deepEqual(JSON.parse(String(row(id)!.contents)), { ids: [], custom: [], pins: {}, order: [] });
    });

    test("a name is repaired, not refused, and the answer has it as it is kept", async () => {
      const w = await person("names");
      const org = putOrg({ [w.id]: "owner" });
      const id = await made(w, org);
      const coder = "\u{1F469}\u200d\u{1F4BB}";
      const england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
      const persian = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645";
      const x = (k: number) => "x".repeat(k);
      let version = 1;
      for (const [typed, kept] of [
        ["", ""], ["   ", ""], ["\u200d", ""], ["\u202e\u2066", ""],
        [coder, coder], [england, england], [persian, persian],
        ["  a \t  b\r\nc\u2028d\u0000e  ", "a b c d e"], ["a\u202eb\u2066c\u200ed", "abcd"], ["a\ud800b", "ab"],
        [x(100), x(100)], [x(101), x(100)], ["\u{1F9A7}".repeat(101), "\u{1F9A7}".repeat(100)], [`${x(99)} y`, x(99)], ["Office copy ".repeat(12), "Office copy ".repeat(12).slice(0, 100).trim()],
        // What would be cut in two goes whole, and no joiner is left at the end.
        [x(98) + coder, x(98)], [x(97) + coder, x(97) + coder], [x(95) + england, x(95)], [x(99) + persian, `${x(99)}\u0645`], [`${x(98)}\u0645\u06cc\u200c\u062e`, `${x(98)}\u0645\u06cc`], [`${x(99)}\u200c\u200d`, x(99)], ["a \u200d ", "a"],
      ]) {
        const added = await create(w, org, SAVED, typed);
        assert.deepEqual(added.body, { ok: true, id: added.body.id, name: kept, version: 1 }, JSON.stringify(typed));
        assert.deepEqual((await save(w, org, id, { version, name: typed })).body, { ok: true, name: kept, version: ++version }, JSON.stringify(typed));
        assert.deepEqual([row(id)!.name, row(String(added.body.id))!.name], [kept, kept]);
        // Kept as it is when it is sent again.
        assert.equal((await save(w, org, id, { version, name: kept })).body.name, kept);
        version++;
      }
    });

    test("saves at once from the same version: one is written, the others get the wall as it is now", async () => {
      const [a, b] = await people("race-a", "race-b");
      const org = putOrg({ [a.id]: "owner", [b.id]: "member" });
      const id = await made(a, org);
      const wanted = Array.from({ length: 8 }, (_, i) => ({ ...SAVED, ids: ["github", `service${i}`] }));
      const rs = await Promise.all(wanted.map((contents, i) => save(i % 2 ? a : b, org, id, { version: 1, contents })));
      const won = rs.findIndex((r) => r.status === 200);
      const now = { id, name: PRIVATE, contents: wanted[won], version: 2 };
      assert.deepEqual(await list(a, org), [now]);
      rs.forEach((r, i) => i !== won && assert.deepEqual([r.status, r.body], [409, { error: "wall_changed", wall: now }]));
      // The change made again on top of that wall goes in. A version from nowhere does not.
      const { version, contents } = rs.find((r) => r.status === 409)!.body.wall as Wall;
      assert.deepEqual((await save(b, org, id, { version, contents: { ...contents, ids: [...contents.ids, "slack"] } })).body, { ok: true, name: PRIVATE, version: 3 });
      for (const v of [1, 2, 4, 99]) assert.deepEqual(said(await save(a, org, id, { version: v, name: "x" })), [409, "wall_changed"]);
      assert.deepEqual((await list(a, org))[0].contents.ids, [...wanted[won].ids, "slack"]);
      // Deleted by one while the other still has it open.
      assert.deepEqual((await remove(a, org, id)).body, { ok: true });
      for (const r of [await save(b, org, id, { version: 3, name: "x" }), await remove(b, org, id)]) assert.deepEqual([r.status, r.body], [404, { error: "not_found" }]);
    });
  });

  describe("asked again", () => {
    test("a wall that was made is not made again: the same request gets the same answer, also at once, once changed, once deleted, and in a full organization", async () => {
      const [a, b] = await people("again-a", "again-b");
      const [org, other] = [putOrg({ [a.id]: "owner", [b.id]: "member" }), putOrg({ [a.id]: "owner" })];
      const request = crypto.randomUUID();
      const send = () => create(a, org, SAVED, ` ${PRIVATE} `, request);
      const rs = await Promise.all(Array.from({ length: 6 }, send));
      const made = { ok: true, id: rs[0].body.id, name: PRIVATE, version: 1 };
      for (const r of rs) assert.deepEqual([r.status, r.body], [200, made]);
      assert.equal(count(org), 1);
      assert.equal(s.log().split(String(made.id)).length, 2, "logged once");
      const id = String(made.id);
      assert.equal((await save(b, org, id, { version: 1, contents: { ids: [], custom: [] } })).status, 200);
      assert.deepEqual((await send()).body, made);
      assert.deepEqual((await list(a, org)).map((w) => [w.id, w.contents, w.version]), [[id, { ids: [], custom: [] }, 2]]);
      fill(org, LIMITS.wallsPerOrganization);
      assert.deepEqual((await send()).body, made);
      assert.deepEqual(said(await create(a, org)), [409, "too_many_walls"]);
      assert.equal((await remove(b, org, id)).status, 200);
      assert.deepEqual((await send()).body, made);
      assert.equal(row(id), undefined, "it does not bring a deleted wall back");
      // Unique in an organization, not across them.
      assert.notEqual((await create(a, other, SAVED, PRIVATE, request)).body.id, id);
      assert.equal(count(other), 1);
      // One refused is not kept, so it can go in once there is room.
      const later = crypto.randomUUID();
      fill(org, LIMITS.wallsPerOrganization);
      assert.deepEqual(said(await create(a, org, SAVED, PRIVATE, later)), [409, "too_many_walls"]);
      run("delete from wall where organization_id = ?", org);
      assert.equal((await create(a, org, SAVED, PRIVATE, later)).status, 200);
    });

    test("a change made by one person is not saved in the session of another, whether they are in the organization or not", async () => {
      const [a, colleague, outsider] = await people("else-a", "else-b", "else-c");
      const org = putOrg({ [a.id]: "owner", [colleague.id]: "member" });
      const id = await made(a, org);
      const before = row(id);
      for (const now of [colleague, outsider])
        for (const r of [
          await ask(at(org), now, { userId: a.id, request: crypto.randomUUID(), name: "x", contents: SAVED }),
          await ask(at(org, `/${id}/save`), now, { userId: a.id, version: 1, name: "x" }),
          await ask(at(org, `/${id}/delete`), now, { userId: a.id }),
        ])
          assert.deepEqual([r.status, r.body], [409, { error: "someone_else" }]);
      assert.deepEqual([row(id), count(org), requests(org)], [before, 1, 1]);
      // The page learns its own person's id from the same answer that says who is signed in.
      assert.equal(((await ask("/api/me", colleague)).body.user as { id: string }).id, colleague.id);
    });
  });

  describe("limits", () => {
    test(`${LIMITS.wallsPerOrganization} walls in an organization, also when many are made at once`, async () => {
      const w = await person("many");
      const [org, other] = [putOrg({ [w.id]: "owner" }), putOrg({ [w.id]: "owner" })];
      fill(org, LIMITS.wallsPerOrganization - 3);
      const rs = await Promise.all(Array.from({ length: 12 }, () => create(w, org)));
      assert.equal(rs.filter((r) => r.status === 200).length, 3);
      for (const r of rs.filter((x) => x.status !== 200)) assert.deepEqual(said(r), [409, "too_many_walls"]);
      assert.equal(count(org), LIMITS.wallsPerOrganization);
      assert.equal((await list(w, org)).length, LIMITS.wallsPerOrganization);
      await made(w, other);
      assert.equal((await remove(w, org, String(rs.find((r) => r.status === 200)!.body.id))).status, 200);
      await made(w, org);
    });

    test("a request that made a wall is remembered until there are too many newer ones, in its own organization", async () => {
      const w = await person("requests");
      const [org, other] = [putOrg({ [w.id]: "owner" }), putOrg({ [w.id]: "owner" })];
      const put = (o: string, k: number, at: number) =>
        run("with recursive c(i) as (select 1 union all select i + 1 from c where i < ?) insert into wall_request (organization_id, id, wall_id, created_at) select ?, 'r' || i, 'gone', ? + i from c", k, o, at);
      put(org, LIMITS.wallRequests + 5, 0);
      put(other, LIMITS.wallRequests + 5, 0);
      const request = crypto.randomUUID();
      const first = await create(w, org, SAVED, PRIVATE, request);
      assert.equal(first.status, 200);
      assert.equal(requests(org), LIMITS.wallRequests);
      assert.equal(n("select min(created_at) as n from wall_request where organization_id = ?", org), 7, "the oldest go");
      assert.equal(requests(other), LIMITS.wallRequests + 5, "another organization's are left alone");
      assert.deepEqual((await create(w, org, SAVED, PRIVATE, request)).body, first.body);
      assert.equal(count(org), 1);
    });

    test("a wall or a name that cannot be kept is refused, with a reason, and nothing is written", async () => {
      const w = await person("hostile");
      const org = putOrg({ [w.id]: "owner" });
      const id = await made(w, org);
      const before = row(id);
      const L = LIMITS.wall;
      const ids = (k: number) => Array.from({ length: k }, (_, i) => `s${i}`);
      const long = "x".repeat(L.textLength + 1);
      const empty = { ids: [], custom: [] };
      const raw = (json: string) => ({ raw: json });
      const invalid: unknown[] = [
        null, "github", [], {}, { ids: [] }, { custom: [] }, { ids: "github", custom: [] }, { ids: {}, custom: [] },
        // Keys it does not know, at any depth.
        { ...empty, name: "x" }, { ...empty, toString: 1 }, { ...empty, custom: [feed("a", { onclick: "x" })] },
        raw('{"ids":[],"custom":[],"__proto__":{"x":1}}'), raw(`{"ids":[],"custom":[{"__proto__":{"x":1},${JSON.stringify(feed()).slice(1)}]}`),
        // Service ids.
        ...["", "GitHub", "git hub", "../x", "a/b", "gíthub", "constructor", "__proto__", "x".repeat(65), "custom:https://statuswire.example/", 1, null, ["github"]].map((i) => ({ ...empty, ids: [i] })),
        { ...empty, ids: ["github", "github"] }, { ...empty, order: ["github", "github"] }, { ...empty, order: ["javascript:alert(1)"] }, { ...empty, order: "github" },
        // Chosen parts.
        raw('{"ids":[],"custom":[],"pins":{"__proto__":["x"]}}'), raw('{"ids":[],"custom":[],"pins":{"constructor":["x"]}}'),
        { ...empty, pins: ["x"] }, { ...empty, pins: null }, { ...empty, pins: { github: "API" } }, { ...empty, pins: { github: [1] } }, { ...empty, pins: { github: ["API", "API"] } }, { ...empty, pins: { "Not an id": [] } }, { ...empty, pins: { "custom:javascript:x": [] } },
        // Pasted feeds.
        { ...empty, custom: [feed(), feed()] }, { ...empty, custom: [feed("a", { id: "github" })] }, { ...empty, custom: [feed("a", { id: feed("b").id })] }, { ...empty, custom: [feed("a", { relay: "yes" })] }, { ...empty, custom: [feed("a", { via: "constructor" })] },
        ...["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "ftp://statuswire.example/", "//statuswire.example/", "statuswire.example", "https://", " https://statuswire.example/", "", 1].flatMap((u) => [
          { ...empty, custom: [feed("a", { id: `custom:${u}`, url: u })] },
          { ...empty, custom: [feed("a", { page: u })] },
        ]),
        { ...empty, custom: [{ ...feed(), page: undefined }] },
      ];
      const tooBig: unknown[] = [
        { ...empty, ids: ids(L.services + 1) },
        { ...empty, custom: Array.from({ length: L.feeds + 1 }, (_, i) => feed(String(i))) },
        { ...empty, pins: { github: ids(L.parts + 1) } },
        { ...empty, pins: { github: ids(L.parts / 2), slack: ids(L.parts / 2 + 1) } },
        { ...empty, pins: { github: [long] } },
        { ...empty, custom: [feed("a", { name: long })] },
        { ...empty, custom: [feed("a".repeat(L.addressLength))] },
        // Inside every other limit, and too long all together.
        { ...empty, custom: Array.from({ length: 12 }, (_, i) => feed(`${i}${"a".repeat(1500)}`)) },
        { ...empty, pins: { github: ids(40).map((i) => i.padEnd(L.textLength, "é")) } },
      ];
      const send = (contents: unknown) => {
        const text = JSON.stringify(contents && typeof contents === "object" && "raw" in contents ? "@" : contents).replace('"@"', () => (contents as { raw: string }).raw);
        return Promise.all([ask(at(org), w, `{"userId":"${w.id}","request":"${crypto.randomUUID()}","name":"${PRIVATE}","contents":${text}}`), ask(at(org, `/${id}/save`), w, `{"userId":"${w.id}","version":1,"contents":${text}}`)]);
      };
      for (const [walls, answer] of [[invalid, [400, "invalid_wall"]], [tooBig, [413, "wall_too_big"]]] as const)
        for (const contents of walls) for (const r of await send(contents)) assert.deepEqual([said(r), Object.keys(r.body)], [answer, ["error"]], JSON.stringify(contents).slice(0, 200));
      for (const r of await send({ ...empty, custom: [feed("a", { name: "x".repeat(LIMITS.requestBodyBytes) })] })) assert.deepEqual(said(r), [413, "too_large"]);
      for (const name of ["x".repeat(1001), 1, null, ["x"], {}]) {
        assert.deepEqual(said(await create(w, org, SAVED, name)), [400, "invalid_name"], JSON.stringify(name));
        assert.deepEqual(said(await save(w, org, id, { version: 1, name })), [400, "invalid_name"], JSON.stringify(name));
      }
      // The rest of a request: nothing to save, no version or a wrong one, an id or an owner of one's own choosing.
      for (const body of [{ version: 1 }, { name: "x" }, { version: "1", name: "x" }, { version: 0, name: "x" }, { version: 1.5, name: "x" }, { version: 1, name: "x", id: "mine" }, { version: 1, name: "x", organizationId: org }]) assert.deepEqual(said(await save(w, org, id, body)), [400, "invalid_wall"], JSON.stringify(body));
      const whole = { userId: w.id, request: crypto.randomUUID(), name: "x", contents: SAVED };
      for (const body of [{ ...whole, id: "mine" }, { ...whole, request: undefined }, { ...whole, request: "short" }, { ...whole, request: "x".repeat(65) }, { ...whole, request: 1 }, { ...whole, userId: undefined }, { ...whole, userId: 1 }]) assert.deepEqual(said(await ask(at(org), w, body)), [400, "invalid_wall"], JSON.stringify(body));
      for (const [rest, body] of [["/save", { version: 1, name: "x" }], ["/delete", {}], ["/delete", { userId: w.id, version: 1 }]] as const) assert.equal((await ask(at(org, `/${id}${rest}`), w, body)).status, 400, rest);
      assert.deepEqual(said(await ask(at(org), w, "{not json")), [400, "bad_request"]);
      assert.deepEqual(row(id), before);
      assert.equal(count(org), 1);
      assert.equal(({} as Record<string, unknown>).x, undefined);
    });
  });

  test("walls are deleted with their organization, and with a person whose only organization it was", async () => {
    const [w, host, target, admin] = await people("del", "del-host", "del-target", "del-admin");
    const own = one<{ id: string }>("select organization_id as id from member where user_id = ?", w.id).id;
    const second = putOrg({ [w.id]: "owner" });
    const shared = putOrg({ [host.id]: "owner", [w.id]: "member" });
    const theirs = one<{ id: string }>("select organization_id as id from member where user_id = ?", target.id).id;
    for (const [who, org] of [[w, own], [w, second], [w, shared], [target, theirs]] as const) for (let i = 0; i < 2; i++) await made(who, org);
    assert.equal((await ask(`/api/organizations/${second}/delete`, w, {})).status, 200);
    assert.deepEqual([own, second, shared, theirs].map(count), [2, 0, 2, 2]);
    assert.equal((await ask("/api/account/delete", w, {})).status, 200);
    // The ones made in somebody else's organization belong to it, and stay.
    assert.deepEqual([own, second, shared, theirs].map(count), [0, 0, 2, 2]);
    run("update user set role = 'admin' where id = ?", admin.id);
    assert.equal((await ask("/api/auth/admin/remove-user", admin, { userId: target.id })).status, 200);
    run("update user set role = null where id = ?", admin.id);
    assert.deepEqual([own, second, shared, theirs].map(count), [0, 0, 2, 0]);
    for (const table of ["wall", "wall_request"]) assert.equal(n(`select count(*) as n from ${table} where organization_id not in (select id from organization)`), 0);
    assert.deepEqual([own, second, shared, theirs].map(requests), [0, 0, 2, 0]);
  });

  // Last: over everything the tests above did, and a write that fails in the database.
  test("no log line holds a wall's name, contents or feed address", async () => {
    const w = await person("log");
    const org = putOrg({ [w.id]: "owner" });
    const id = await made(w, org);
    const from = s.log().length;
    s.db().exec("create trigger fail_wall before update on wall begin select raise(abort, 'forced failure'); end");
    try {
      const r = await save(w, org, id, { version: 1, name: PRIVATE, contents: SAVED });
      assert.deepEqual([r.status, Object.keys(r.body).sort()], [500, ["error", "requestId"]]);
    } finally {
      s.db().exec("drop trigger fail_wall");
    }
    await new Promise((r) => setTimeout(r, 500)); // wrangler passes the log line on a moment later
    assert.match(logSince(s, from), /"event":"request_failed"/);
    for (const event of ["wall_created", "wall_deleted"]) assert.ok(s.log().includes(event), event);
    assert.ok(!s.log().includes(PRIVATE));
  });
});
