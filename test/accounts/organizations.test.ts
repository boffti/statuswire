// Organizations, members, invitations, sessions and connected sign-ins, end to end on one runtime (RUNTIME=node or
// worker). One table holds every route and what each kind of person gets from it; the rest try to break the rules.
// Google is the stub in stub-oauth.ts. Needs no browser. The Node server and wrangler dev both serve the accounts
// build in out/, so run MODE=accounts SIGNUP=closed pnpm build:static first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import { after, before, beforeEach, describe, test } from "node:test";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { makeCounters } from "../../server/counters.ts";
import { invitation as invitationEmail } from "../../server/email-templates.ts";
import { LIMITS } from "../../server/limits.ts";
import { makeOrganizations } from "../../server/organizations.ts";
import * as schema from "../../server/schema.ts";
import { ASK, type Asked, askEnds, askFor, call as rawCall, CHECK, enter, events, freshIp, mailCount, mailFor, portOffset, type Reply, type Runtime, SECRET, type Server, signIn as rawSignIn, start, until } from "./harness.ts";
import { type Person, startStub } from "./stub-oauth.ts";

const runtime = (process.env.RUNTIME ?? "node") as Runtime;
const portBase = (runtime === "node" ? 3700 : 3710) + portOffset;
const STUB = (runtime === "node" ? 3720 : 3721) + portOffset;
const stubUrl = `http://localhost:${STUB}`;
const DAY = 24 * 60 * 60 * 1000;

let stub: HttpServer;
let open: Server; // sign-up open
let closed: Server; // sign-up closed
let small: Server; // sign-up open, a daily email budget of 8, so invitations may use 2
let owner: Server; // MODE=owner

before(async () => {
  stub = await startStub(STUB);
  const common = { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, MAIL: "console", STUB_URL: stubUrl, EMAIL_DAILY_BUDGET: "5000", GOOGLE_CLIENT_ID: "test-google", GOOGLE_CLIENT_SECRET: "test-google-secret", GITHUB_CLIENT_ID: "test-github", GITHUB_CLIENT_SECRET: "test-github-secret" };
  [open, closed, small, owner] = await Promise.all([
    start(runtime, "orgs-open", portBase, { ...common, SIGNUP: "open" }),
    start(runtime, "orgs-closed", portBase + 2, { ...common, SIGNUP: "closed" }),
    start(runtime, "orgs-small", portBase + 4, { ...common, SIGNUP: "open", EMAIL_DAILY_BUDGET: "8" }),
    start(runtime, "orgs-owner", portBase + 6, { ...common, MODE: "owner", SIGNUP: "closed" }),
  ]);
});
after(async () => {
  await Promise.all([open, closed, small, owner].map((s) => s?.stop()));
  stub?.close();
});

// Every answer and every session cookie seen, for the check at the end that no answer holds a session token or an
// invitation's secret.
const replies: { path: string; text: string }[] = [];
const cookies = new Set<string>();
const secrets = new Set<string>();
type CallOptions = Parameters<typeof rawCall>[2];
async function call(s: Server, path: string, o: CallOptions = {}): Promise<Reply> {
  const r = await rawCall(s, path, { ip: freshIp(), ...o });
  replies.push({ path, text: JSON.stringify(r.body) + JSON.stringify([...r.headers].filter(([k]) => k !== "set-cookie")) });
  return r;
}
async function signIn(s: Server, email: string) {
  const cookie = await rawSignIn(s, email);
  cookies.add(cookie);
  return cookie;
}

const run = (s: Server, q: string, ...a: unknown[]) => s.db().prepare(q).run(...a);
const one = <T = Record<string, unknown>>(s: Server, q: string, ...a: unknown[]) => s.db().prepare(q).get(...a) as T;
const n = (s: Server, q: string, ...a: unknown[]) => one<{ n: number }>(s, q, ...a).n;
const idOf = (s: Server, email: string) => one<{ id: string }>(s, "select id from user where email = ?", email).id;
const noLimits = () => [open, closed].forEach((s) => run(s, "delete from limit_counter where key like 'invite-%' or key like 'day%'"));
beforeEach(noLimits);

let seq = 0;
const address = (what: string) => `${what}-${++seq}@example.com`;
type Who = { email: string; id: string; cookie: string };
async function person(s: Server, what: string): Promise<Who> {
  const email = address(what);
  const cookie = await signIn(s, email);
  return { email, id: idOf(s, email), cookie };
}
// Someone with an account and a personal organization but no session, put straight in the database.
function putPerson(s: Server, what: string) {
  const email = address(what);
  const id = crypto.randomUUID();
  run(s, "insert into user (id, name, email, email_verified) values (?, '', ?, 1)", id, email);
  putOrg(s, { [id]: "owner" });
  return { email, id };
}
function putMember(s: Server, orgId: string, userId: string, role: string) {
  const id = crypto.randomUUID();
  run(s, "insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, ?, ?)", id, orgId, userId, role, Date.now());
  return id;
}
function putOrg(s: Server, members: Record<string, string>) {
  const id = crypto.randomUUID();
  run(s, "insert into organization (id, name, slug, created_at) values (?, 'Fixture Zebra', ?, ?)", id, crypto.randomUUID(), Date.now());
  return { id, memberOf: Object.fromEntries(Object.entries(members).map(([userId, role]) => [userId, putMember(s, id, userId, role)])) as Record<string, string> };
}
const EMPTY_WALL = { ids: [], custom: [] };
function putWall(s: Server, orgId: string) {
  const id = crypto.randomUUID();
  run(s, "insert into wall (id, organization_id, name, contents, version, created_at, updated_at) values (?, ?, 'Lobby', ?, 1, 0, 0)", id, orgId, JSON.stringify(EMPTY_WALL));
  return id;
}
const roleOf = (s: Server, orgId: string, userId: string) => one<{ role: string } | undefined>(s, "select role from member where organization_id = ? and user_id = ?", orgId, userId)?.role;
const owners = (s: Server, orgId: string) => n(s, "select count(*) as n from member where organization_id = ? and role = 'owner'", orgId);
const activeOf = (s: Server, w: Who) => one<{ a: string | null }>(s, "select active_organization_id as a from session where user_id = ?", w.id).a;
const makeOld = (s: Server, w: Who) => run(s, "update session set created_at = created_at - ? where user_id = ?", (LIMITS.freshSignInSeconds + 60) * 1000, w.id);

const invite = (s: Server, by: Who, orgId: string, email: string, role = "member") => call(s, `/api/organizations/${orgId}/invitations`, { body: { email, role }, cookie: by.cookie });
// Invites, and returns the invitation's id and the secret from its email.
async function invited(s: Server, by: Who, orgId: string, email: string, role = "member") {
  const to = email.toLowerCase();
  const had = mailCount(s, to);
  const r = await invite(s, by, orgId, email, role);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const token = await mailFor(s, to, had);
  secrets.add(token);
  return { id: String(r.body.id), token };
}
const look = (s: Server, token: string) => call(s, "/api/invitations/look", { body: { token } });
const accept = (s: Server, w: Who, id: string) => call(s, `/api/invitations/${id}/accept`, { body: {}, cookie: w.cookie });
const statuses = (rs: Reply[]) => rs.map((r) => r.status).sort();

// Google or GitHub sign-in by hand, following each redirect as a browser would. Returns the session cookie, or null.
// With link (a session cookie) it connects the provider to that account instead.
async function socialSignIn(s: Server, provider: "google" | "github", p: Person, link?: string): Promise<string | null> {
  await fetch(`${stubUrl}/control`, { method: "POST", body: JSON.stringify(p) });
  const ip = freshIp();
  const begun = await fetch(`${s.base}/api/auth/${link ? "link-social" : "sign-in/social"}`, { method: "POST", headers: { origin: s.base, "content-type": "application/json", "x-test-ip": ip, ...(link && { cookie: link }) }, body: JSON.stringify({ provider, callbackURL: "/api/sign-in/next" }) });
  const jar = [...begun.headers.getSetCookie().map((c) => c.split(";")[0]), ...(link ? [link] : [])].join("; ");
  const { url } = (await begun.json()) as { url: string };
  const back = (await fetch(`${stubUrl}/${provider}/authorize${new URL(url).search}`, { redirect: "manual" })).headers.get("location")!;
  const done = await fetch(back, { headers: { cookie: jar, "x-test-ip": ip }, redirect: "manual" });
  const cookie = done.headers.getSetCookie().find((c) => c.startsWith("__Host-sw_session="))?.split(";")[0] ?? null;
  if (cookie) cookies.add(cookie);
  return cookie;
}
const googleSignIn = (s: Server, p: Person) => socialSignIn(s, "google", p);

// The server's own code on this runtime's database file, called from here, so that a test can change something at an
// exact moment: between enter() and what follows, or (between) after a method's own check and right before its write.
function storeOf(s: Server, between?: () => void) {
  const orm = drizzle(s.db(), { schema });
  const atomic = async (statements: SQL[]) => {
    between?.();
    return orm.transaction((tx) => statements.map((q) => tx.run(q).changes));
  };
  return { db: orm as never, atomic };
}
async function entered(s: Server, userId: string, orgId: string, permission: Parameters<ReturnType<typeof makeOrganizations>["enter"]>[2], between?: () => void) {
  const r = await makeOrganizations(storeOf(s, between)).enter(userId, orgId, permission);
  assert.ok(r.ok);
  return r.org;
}

// ---- The table. For each route, the answer for: the Owner, an Admin, a Member, a Viewer, a member of another
// organization, and someone signed out. {id} is the organization the first four are in. ----
type Fixture = { org: string; target: string; invitation: string; wall: string; me: string; elsewhere: string; strangerSession: string; token: string };
type Row = { path?: (f: Fixture) => string; body?: (f: Fixture) => unknown; get: number[] };
const inOrg = (rest: string) => (f: Fixture) => `/api/organizations/${f.org}${rest}`;
const all = (status: number) => Array(6).fill(status) as number[];
const signedIn = (status: number) => [...Array(5).fill(status), 401] as number[];
const TABLE: Record<string, Row> = {
  "get /api/organizations": { get: signedIn(200) },
  "post /api/organizations": { body: () => ({ name: "Another" }), get: signedIn(200) },
  "post /api/organizations/{id}/open": { path: inOrg("/open"), get: [200, 200, 200, 200, 404, 401] },
  "post /api/organizations/{id}/leave": { path: inOrg("/leave"), get: [409, 200, 200, 200, 404, 401] },
  "post /api/organizations/{id}/name": { path: inOrg("/name"), body: () => ({ name: "Renamed" }), get: [200, 403, 403, 403, 404, 401] },
  "post /api/organizations/{id}/owner": { path: inOrg("/owner"), body: (f) => ({ memberId: f.target }), get: [200, 403, 403, 403, 404, 401] },
  "post /api/organizations/{id}/delete": { path: inOrg("/delete"), get: [200, 403, 403, 403, 404, 401] },
  "get /api/organizations/{id}/members": { path: inOrg("/members"), get: [200, 200, 200, 200, 404, 401] },
  "post /api/organizations/{id}/members/{memberId}/role": { path: (f) => inOrg(`/members/${f.target}/role`)(f), body: () => ({ role: "viewer" }), get: [200, 200, 403, 403, 404, 401] },
  "post /api/organizations/{id}/members/{memberId}/remove": { path: (f) => inOrg(`/members/${f.target}/remove`)(f), get: [200, 200, 403, 403, 404, 401] },
  "get /api/organizations/{id}/invitations": { path: inOrg("/invitations"), get: [200, 200, 403, 403, 404, 401] },
  "post /api/organizations/{id}/invitations": { path: inOrg("/invitations"), body: () => ({ email: address("table"), role: "member" }), get: [200, 200, 403, 403, 404, 401] },
  "post /api/organizations/{id}/invitations/{invitationId}/send": { path: (f) => inOrg(`/invitations/${f.invitation}/send`)(f), get: [200, 200, 403, 403, 404, 401] },
  "post /api/organizations/{id}/invitations/{invitationId}/cancel": { path: (f) => inOrg(`/invitations/${f.invitation}/cancel`)(f), get: [200, 200, 403, 403, 404, 401] },
  "get /api/organizations/{id}/walls": { path: inOrg("/walls"), get: [200, 200, 200, 200, 404, 401] },
  "post /api/organizations/{id}/walls": { path: inOrg("/walls"), body: (f) => ({ userId: f.me, request: crypto.randomUUID(), name: "Lobby", contents: EMPTY_WALL }), get: [200, 200, 200, 403, 404, 401] },
  "post /api/organizations/{id}/walls/{wallId}/save": { path: (f) => inOrg(`/walls/${f.wall}/save`)(f), body: (f) => ({ userId: f.me, version: 1, name: "Lobby" }), get: [200, 200, 200, 403, 404, 401] },
  "post /api/organizations/{id}/walls/{wallId}/delete": { path: (f) => inOrg(`/walls/${f.wall}/delete`)(f), body: (f) => ({ userId: f.me }), get: [200, 200, 200, 403, 404, 401] },
  "get /api/invitations": { get: signedIn(200) },
  // The secret is the pass: anyone who holds the link may see what it is for.
  "post /api/invitations/look": { body: (f) => ({ token: f.token }), get: all(200) },
  // The invitation is to somebody else's address, so for all of these people it does not exist.
  "post /api/invitations/{id}/accept": { path: (f) => `/api/invitations/${f.invitation}/accept`, get: signedIn(404) },
  "post /api/invitations/{id}/decline": { path: (f) => `/api/invitations/${f.invitation}/decline`, get: signedIn(404) },
  // Works on the active organization: this one for the first four, their own for the fifth.
  "post /api/organization/name": { body: () => ({ skip: true }), get: [200, 403, 403, 403, 200, 401] },
  "get /api/me": { get: signedIn(200) },
  "get /api/account/sessions": { get: signedIn(200) },
  "post /api/account/sessions/{id}/sign-out": { path: (f) => `/api/account/sessions/${f.strangerSession}/sign-out`, get: signedIn(404) },
  "post /api/account/providers/{provider}/disconnect": { path: () => "/api/account/providers/google/disconnect", get: signedIn(404) },
  "post /api/account/fresh-code": { get: signedIn(200) },
  // The Owner has other people in the organization, so must hand it over first.
  "post /api/account/delete": { get: [409, 200, 200, 200, 200, 401] },
  "get /api/sign-in/options": { get: all(200) },
  "get /api/sign-in/next": { get: all(302) },
  "post /api/sign-in/code": { body: () => ({ email: address("t-code") }), get: all(200) },
  "post /api/sign-in/code/check": { body: () => ({ code: "000000" }), get: all(400) },
  "post /api/setup": { body: () => ({ code: "WRONG-CODE", email: "nobody@example.com" }), get: all(403) },
};
// Better Auth's own routes that are switched on. Anything it adds, or that is switched back on, must be put here.
const LIBRARY = [
  "account-info", "admin/ban-user", "admin/has-permission", "admin/list-users", "admin/remove-user", "admin/revoke-user-session", "admin/revoke-user-sessions", "admin/unban-user",
  "callback/{id}", "change-email", "change-password", "delete-user", "delete-user/callback", "error", "get-access-token", "get-session", "link-social", "list-accounts", "ok", "refresh-token",
  "request-password-reset", "reset-password", "reset-password/{token}", "revoke-other-sessions", "revoke-sessions", "send-verification-email", "sign-in/email", "sign-in/social",
  "sign-out", "sign-up/email", "update-user", "verify-email", "verify-password",
];

describe(`organizations on ${runtime}`, () => {
  describe("every route, for every role", () => {
    test("the table holds every route there is", async () => {
      const paths = (await call(open, "/api/openapi.json")).body.paths as Record<string, Record<string, unknown>>;
      const served = Object.entries(paths).flatMap(([p, item]) => Object.keys(item).map((m) => `${m} ${p}`));
      assert.deepEqual(served.filter((r) => !r.includes(" /api/auth/")).sort(), Object.keys(TABLE).sort());
      assert.deepEqual([...new Set(served.filter((r) => r.includes(" /api/auth/")).map((r) => r.split("/api/auth/")[1]))].sort(), LIBRARY);
      // Routes made without app.openapi are not in that document, so they are read from the source.
      const plain = ["accounts.ts", "organization-routes.ts", "wall-routes.ts"].flatMap((f) =>
        [...readFileSync(new URL(`../../server/${f}`, import.meta.url), "utf8").matchAll(/\bapp\.(?!openapi\(|request|getOpenAPI|notFound|onError|use\()(\w+)\([^"]*"([^"]+)"/g)].map((m) => `${m[1]} ${m[2].startsWith("/") ? m[2] : `[${m[2]}]`}`),
      );
      assert.deepEqual(plain, ["post /api/auth/link-social", "on [GET]", "get /api/openapi.json"]);
    });

    test("only organizations.ts reads or writes organization data", () => {
      for (const f of ["accounts.ts", "organization-routes.ts", "wall-routes.ts"]) {
        const code = readFileSync(new URL(`../../server/${f}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
        assert.doesNotMatch(code, /import \{[^}]*\b(organization|member|invitation|wall|wallRequest)\b[^}]*\} from "\.\/schema/, f);
        assert.doesNotMatch(code, /query\.(organization|member|invitation|wall|wallRequest)\b|(FROM|INTO|UPDATE|JOIN) (organization|member|invitation|wall|wall_request)\b/, f);
      }
    });

    for (const [name, row] of Object.entries(TABLE))
      test(name, async () => {
        const people = await Promise.all(["owner", "admin", "member", "viewer", "outsider"].map((r) => person(open, `t-${r}`)));
        const stranger = await person(open, "t-stranger");
        const got: number[] = [];
        for (let i = 0; i < 6; i++) {
          const target = putPerson(open, "t-target");
          // The same people in a new organization each time, so that what one of them did does not change the next answer.
          const still = people.slice(0, 4).filter((p) => n(open, "select count(*) as n from user where id = ?", p.id));
          const roles = Object.fromEntries(still.map((p) => [p.id, ["owner", "admin", "member", "viewer"][people.indexOf(p)]]));
          const org = putOrg(open, { ...roles, [target.id]: "member" });
          for (const p of still) run(open, "update session set active_organization_id = ? where user_id = ?", org.id, p.id);
          const elsewhere = putOrg(open, { [stranger.id]: "owner" });
          const { id: invitation, token } = await invited(open, people[0], org.id, address("t-invited"));
          const f: Fixture = { org: org.id, target: org.memberOf[target.id], invitation, token, wall: putWall(open, org.id), me: people[i]?.id ?? "nobody", elsewhere: elsewhere.id, strangerSession: one<{ id: string }>(open, "select id from session where user_id = ?", stranger.id).id };
          const r = await call(open, row.path?.(f) ?? name.split(" ")[1], { cookie: people[i]?.cookie, ...(name.startsWith("post") && { body: row.body?.(f) ?? {} }) });
          got.push(r.status);
          assert.ok(n(open, "select count(*) as n from organization where id = ?", org.id) === 0 || owners(open, org.id) === 1, "one Owner");
          run(open, "delete from organization where id in (?, ?)", org.id, elsewhere.id);
          noLimits();
        }
        assert.deepEqual(got, row.get, "Owner, Admin, Member, Viewer, someone from another organization, signed out");
      });

    test("whom each role may change, remove, invite and cancel", async () => {
      const [boss, admin, member, viewer] = await Promise.all(["owner", "admin", "member", "viewer"].map((r) => person(open, `m-${r}`)));
      const may: Record<string, string[]> = { owner: ["admin", "member", "viewer"], admin: ["member", "viewer"], member: [], viewer: [] };
      const org = putOrg(open, { [boss.id]: "owner", [admin.id]: "admin", [member.id]: "member", [viewer.id]: "viewer" });
      const at = `/api/organizations/${org.id}`;
      for (const [actor, who] of Object.entries({ owner: boss, admin, member, viewer }))
        for (const target of ["owner", "admin", "member", "viewer"]) {
          noLimits();
          const allowed = may[actor].includes(target);
          // On themselves: always refused.
          const own = await call(open, `${at}/members/${org.memberOf[who.id]}/role`, { body: { role: "viewer" }, cookie: who.cookie });
          assert.equal(own.status, 403);
          if (may[actor].length) assert.equal(own.body.error, "not_yourself");
          assert.equal((await call(open, `${at}/members/${org.memberOf[who.id]}/remove`, { body: {}, cookie: who.cookie })).status, 403);
          if (target === "owner") {
            const id = org.memberOf[boss.id];
            assert.equal((await call(open, `${at}/members/${id}/role`, { body: { role: "admin" }, cookie: who.cookie })).status, 403, `${actor} demotes the Owner`);
            assert.equal((await call(open, `${at}/members/${id}/remove`, { body: {}, cookie: who.cookie })).status, 403, `${actor} removes the Owner`);
          } else {
            const p = putPerson(open, "m-target");
            const id = putMember(open, org.id, p.id, target);
            // From this role to a role everyone who may act can give.
            const to = target === "viewer" ? "member" : "viewer";
            assert.equal((await call(open, `${at}/members/${id}/role`, { body: { role: to }, cookie: who.cookie })).status, allowed ? 200 : 403, `${actor} changes ${target}`);
            run(open, "update member set role = ? where id = ?", target, id);
            // From Viewer to this role.
            const p2 = putMember(open, org.id, putPerson(open, "m-raise").id, target === "viewer" ? "member" : "viewer");
            assert.equal((await call(open, `${at}/members/${p2}/role`, { body: { role: target }, cookie: who.cookie })).status, allowed ? 200 : 403, `${actor} makes someone ${target}`);
            assert.equal((await call(open, `${at}/members/${id}/remove`, { body: {}, cookie: who.cookie })).status, allowed ? 200 : 403, `${actor} removes ${target}`);
            assert.equal((await invite(open, who, org.id, address("m-new"), target)).status, allowed ? 200 : 403, `${actor} invites ${target}`);
            const inv = await invited(open, boss, org.id, address("m-inv"), target);
            for (const action of ["send", "cancel"]) assert.equal((await call(open, `${at}/invitations/${inv.id}/${action}`, { body: {}, cookie: who.cookie })).status, allowed ? 200 : 403, `${actor} ${action} ${target}`);
          }
        }
      assert.equal(owners(open, org.id), 1);
      assert.equal(roleOf(open, org.id, boss.id), "owner");
    });
  });

  describe("breaking in", () => {
    test("nobody becomes Owner by a role, an invitation, or Better Auth's own routes", async () => {
      const [boss, admin] = await Promise.all([person(open, "own-boss"), person(open, "own-admin")]);
      const org = putOrg(open, { [boss.id]: "owner", [admin.id]: "admin" });
      const at = `/api/organizations/${org.id}`;
      for (const w of [boss, admin])
        for (const role of ["owner", "Owner", "admin,owner", ["owner"], "", null]) {
          assert.equal((await call(open, `${at}/members/${org.memberOf[admin.id]}/role`, { body: { role }, cookie: w.cookie })).status, 400);
          assert.equal((await call(open, `${at}/invitations`, { body: { email: address("own"), role }, cookie: w.cookie })).status, 400);
        }
      // An invitation that says Owner, put there by hand, cannot be accepted.
      const guest = await person(open, "own-guest");
      run(open, "insert into invitation (id, organization_id, email, role, expires_at, inviter_id) values ('own-forged', ?, ?, 'owner', ?, ?)", org.id, guest.email, Date.now() + DAY, boss.id);
      assert.equal((await accept(open, guest, "own-forged")).status, 404);
      for (const [path, body] of [
        ["update-member-role", { memberId: org.memberOf[admin.id], role: "owner", organizationId: org.id }],
        ["set-active", { organizationId: org.id }],
        ["create", { name: "x", slug: "x" }],
        ["invite-member", { email: guest.email, role: "owner", organizationId: org.id }],
      ] as const)
        for (const p of [`/api/auth/organization/${path}`, `/api/auth//organization/${path}`, `/api/auth/organization/${path}/`]) assert.equal((await call(open, p, { body, cookie: boss.cookie })).status, 404, p);
      assert.equal(owners(open, org.id), 1);
      assert.equal(roleOf(open, org.id, admin.id), "admin");
    });

    test("ids from another organization are not found, whoever asks", async () => {
      const [a, b] = await Promise.all([person(open, "ids-a"), person(open, "ids-b")]);
      const [pa, pb] = [putPerson(open, "ids-pa"), putPerson(open, "ids-pb")];
      const orgA = putOrg(open, { [a.id]: "owner", [pa.id]: "member" });
      const orgB = putOrg(open, { [b.id]: "owner", [pb.id]: "member" });
      const invB = await invited(open, b, orgB.id, address("ids-inv"));
      const theirs = orgB.memberOf[pb.id];
      const tries: [string, unknown][] = [
        // The other organization's member or invitation, under one's own organization.
        [`${orgA.id}/members/${theirs}/role`, { role: "viewer" }],
        [`${orgA.id}/members/${theirs}/remove`, {}],
        [`${orgA.id}/owner`, { memberId: theirs }],
        [`${orgA.id}/invitations/${invB.id}/send`, {}],
        [`${orgA.id}/invitations/${invB.id}/cancel`, {}],
        // The other organization itself.
        [`${orgB.id}/open`, {}],
        [`${orgB.id}/leave`, {}],
        [`${orgB.id}/name`, { name: "Taken over" }],
        [`${orgB.id}/delete`, {}],
        [`${orgB.id}/owner`, { memberId: theirs }],
        [`${orgB.id}/members/${theirs}/remove`, {}],
        [`${orgB.id}/invitations`, { email: address("ids-x"), role: "member" }],
        [`${orgB.id}/invitations/${invB.id}/cancel`, {}],
      ];
      for (const [path, body] of tries) {
        const r = await call(open, `/api/organizations/${path}`, { body, cookie: a.cookie });
        assert.equal(r.status, 404, path);
        // The same words as for something that does not exist at all.
        const none = await call(open, `/api/organizations/${path.replaceAll(orgB.id, crypto.randomUUID()).replaceAll(theirs, "x").replaceAll(invB.id, "x")}`, { body, cookie: a.cookie });
        assert.deepEqual([none.status, none.body], [r.status, r.body], path);
      }
      // A session whose active organization is one the person is not in (as after a bug) opens nothing.
      run(open, "update session set active_organization_id = ? where user_id = ?", orgB.id, a.id);
      assert.equal((await call(open, "/api/me", { cookie: a.cookie })).body.organization, null);
      assert.equal((await call(open, "/api/organization/name", { body: { name: "Taken over" }, cookie: a.cookie })).status, 403);
      assert.equal(one<{ name: string }>(open, "select name from organization where id = ?", orgB.id).name, "Fixture Zebra");
      assert.equal(n(open, "select count(*) as n from member where organization_id = ?", orgB.id), 2);
      assert.equal((await look(open, invB.token)).status, 200);
    });

    test("an invitation: joins once with its role, and only the invited address", async () => {
      const [boss, guest, other] = await Promise.all([person(open, "inv-boss"), person(open, "inv-guest"), person(open, "inv-other")]);
      const org = putOrg(open, { [boss.id]: "owner" });
      const inv = await invited(open, boss, org.id, guest.email.replace("inv-guest", "Inv-GUEST").replace("example.com", "Example.COM"), "viewer");
      const seen = await look(open, inv.token);
      assert.deepEqual(Object.keys(seen.body).sort(), ["email", "expiresAt", "from", "id", "organization", "role"]);
      assert.equal(seen.cookie, null);
      assert.equal(seen.body.from, boss.email);
      const mine = (await call(open, "/api/invitations", { cookie: guest.cookie })).body.invitations as { id: string; organization: string; from: string; role: string }[];
      assert.deepEqual(mine.map((i) => [i.id, i.from, i.role]), [[inv.id, boss.email, "viewer"]]);
      // Someone else, holding the link and the id, gets nothing, and does not use it up. The Owner neither.
      for (const w of [other, boss]) {
        assert.equal((await accept(open, w, inv.id)).status, 404);
        assert.equal((await call(open, `/api/invitations/${inv.id}/decline`, { body: {}, cookie: w.cookie })).status, 404);
        assert.deepEqual((await call(open, "/api/invitations", { cookie: w.cookie })).body.invitations, []);
      }
      // The secret is not an id, a sign-in code or a session.
      assert.equal((await accept(open, guest, inv.token)).status, 404);
      assert.equal((await call(open, CHECK, { body: { code: inv.token } })).status, 400);
      assert.equal((await call(open, "/api/me", { cookie: `__Host-sw_session=${inv.token}` })).status, 401);
      assert.equal((await accept(open, guest, inv.id)).status, 200);
      assert.equal(roleOf(open, org.id, guest.id), "viewer");
      // Used: gone, for the link and for the person.
      assert.equal((await accept(open, guest, inv.id)).status, 404);
      assert.equal((await look(open, inv.token)).status, 404);
      run(open, "delete from member where organization_id = ? and user_id = ?", org.id, guest.id);
      assert.equal((await accept(open, guest, inv.id)).status, 404, "a used invitation is no way back in");
    });

    test("expired, cancelled, declined and replaced invitations do not work", async () => {
      const [boss, guest] = await Promise.all([person(open, "dead-boss"), person(open, "dead-guest")]);
      const org = putOrg(open, { [boss.id]: "owner" });
      const at = `/api/organizations/${org.id}/invitations`;
      const dead = async (inv: { id: string; token: string }, why: string) => {
        assert.equal((await look(open, inv.token)).status, 404, why);
        assert.equal((await accept(open, guest, inv.id)).status, 404, why);
        assert.deepEqual((await call(open, "/api/invitations", { cookie: guest.cookie })).body.invitations, [], why);
        assert.deepEqual((await call(open, at, { cookie: boss.cookie })).body.invitations, [], why);
        assert.equal(roleOf(open, org.id, guest.id), undefined, why);
        noLimits();
      };
      const expired = await invited(open, boss, org.id, guest.email);
      run(open, "update invitation set expires_at = ? where id = ?", Date.now() - 1000, expired.id);
      assert.equal((await call(open, `${at}/${expired.id}/send`, { body: {}, cookie: boss.cookie })).status, 404, "an expired one is not brought back");
      await dead(expired, "expired");
      const cancelled = await invited(open, boss, org.id, guest.email); // an expired one does not stand in the way
      assert.equal((await call(open, `${at}/${cancelled.id}/cancel`, { body: {}, cookie: boss.cookie })).status, 200);
      await dead(cancelled, "cancelled");
      const declined = await invited(open, boss, org.id, guest.email);
      assert.equal((await call(open, `/api/invitations/${declined.id}/decline`, { body: {}, cookie: guest.cookie })).status, 200);
      await dead(declined, "declined");
      // Sent again: a new secret, and the old link is dead.
      const first = await invited(open, boss, org.id, guest.email);
      const life = () => one<{ expires_at: number; created_at: number }>(open, "select expires_at, created_at from invitation where id = ?", first.id);
      assert.equal(life().expires_at - life().created_at, 7 * DAY, "works for 7 days");
      run(open, "update invitation set expires_at = ? where id = ?", Date.now() + 60_000, first.id);
      const had = mailCount(open, guest.email);
      assert.equal((await call(open, `${at}/${first.id}/send`, { body: {}, cookie: boss.cookie })).status, 200);
      const second = await mailFor(open, guest.email, had);
      secrets.add(second);
      assert.notEqual(second, first.token);
      assert.ok(Math.abs(life().expires_at - Date.now() - 7 * DAY) < 60_000, "and 7 days more when sent again");
      assert.equal((await look(open, first.token)).status, 404);
      assert.equal((await look(open, second)).body.id, first.id);
      // Only its hash is kept.
      assert.notEqual(one<{ token_hash: string }>(open, "select token_hash from invitation where id = ?", first.id).token_hash, second);
      assert.equal((await accept(open, guest, first.id)).status, 200);
    });

    test("an invitation ends when its sender can no longer send it", async () => {
      const [boss, admin, guest] = await Promise.all([person(open, "gone-boss"), person(open, "gone-admin"), person(open, "gone-guest")]);
      const org = putOrg(open, { [boss.id]: "owner", [admin.id]: "admin" });
      const at = `/api/organizations/${org.id}/members/${org.memberOf[admin.id]}`;
      const byAdmin = await invited(open, admin, org.id, guest.email);
      const byBoss = await invited(open, boss, org.id, address("gone-kept"));
      assert.equal((await call(open, `${at}/role`, { body: { role: "member" }, cookie: boss.cookie })).status, 200);
      assert.equal((await accept(open, guest, byAdmin.id)).status, 404, "sender made a Member");
      assert.equal((await look(open, byBoss.token)).status, 200);
      assert.equal((await call(open, `${at}/role`, { body: { role: "admin" }, cookie: boss.cookie })).status, 200);
      const again = await invited(open, admin, org.id, guest.email);
      assert.equal((await call(open, `${at}/remove`, { body: {}, cookie: boss.cookie })).status, 200);
      assert.equal((await accept(open, guest, again.id)).status, 404, "sender removed");
      noLimits();
      putMember(open, org.id, admin.id, "admin");
      const left = await invited(open, admin, org.id, guest.email);
      assert.equal((await call(open, `/api/organizations/${org.id}/leave`, { body: {}, cookie: admin.cookie })).status, 200);
      assert.equal(n(open, "select count(*) as n from invitation where id = ?", left.id), 0, "sender left");
      // Handed over: the old Owner is an Admin now, so the Admin they invited is dropped and the Member is not.
      const next = putMember(open, org.id, admin.id, "member");
      const asAdmin = await invited(open, boss, org.id, guest.email, "admin");
      assert.equal((await call(open, `/api/organizations/${org.id}/owner`, { body: { memberId: next }, cookie: boss.cookie })).status, 200);
      assert.equal(n(open, "select count(*) as n from invitation where id = ?", asAdmin.id), 0, "an Admin's invitation from the old Owner");
      assert.equal((await look(open, byBoss.token)).status, 200, "a Member's invitation from the old Owner stays");
    });

    test("banning someone ends their invitations for good, unbanned or not", async () => {
      const [inst, boss, guest] = await Promise.all([person(open, "ban-inst"), person(open, "ban-boss"), person(open, "ban-guest")]);
      run(open, "update user set role = 'admin' where id = ?", inst.id);
      const org = putOrg(open, { [boss.id]: "owner" });
      const inv = await invited(open, boss, org.id, guest.email);
      const as = await entered(open, boss.id, org.id, "manage invitations");
      const admin = (what: string) => call(open, `/api/auth/admin/${what}`, { body: { userId: boss.id }, cookie: inst.cookie });
      assert.equal((await admin("ban-user")).status, 200);
      assert.equal((await accept(open, guest, inv.id)).status, 404);
      assert.equal((await as.invite(address("ban-late"), "member", "ban-late")).ok, false, "a request that was already under way");
      assert.equal((await admin("unban-user")).status, 200);
      assert.equal((await accept(open, guest, inv.id)).status, 404);
      assert.equal((await look(open, inv.token)).status, 404);
      assert.equal(n(open, "select count(*) as n from invitation where organization_id = ?", org.id), 0);
      run(open, "update user set role = null where id = ?", inst.id);
    });

    test("a Google or GitHub address with a character outside ASCII is refused, not read as the ASCII one", async () => {
      for (const provider of ["google", "github"] as const) {
        const email = address(`kate-${provider}`);
        // The Kelvin sign, U+212A, is k in lower case.
        const p = { id: String(90_000 + seq), email: email.replace("k", "\u212A"), verified: true, name: "Mallory" };
        assert.equal(await socialSignIn(open, provider, p), null, provider);
        assert.equal(n(open, "select count(*) as n from user where email = ?", email), 0, provider);
        const cookie = await signIn(open, email);
        await socialSignIn(open, provider, p, cookie);
        assert.equal(n(open, "select count(*) as n from account where user_id = ?", idOf(open, email)), 0, `${provider}: not connected either`);
        await socialSignIn(open, provider, { ...p, email }, cookie);
        assert.equal(n(open, "select count(*) as n from account where user_id = ?", idOf(open, email)), 1, `${provider}: the real address is`);
      }
    });

    test("a removed or demoted member loses the organization at once, and keeps their account", async () => {
      const [boss, w] = await Promise.all([person(open, "rm-boss"), person(open, "rm-member")]);
      const own = activeOf(open, w);
      const org = putOrg(open, { [boss.id]: "owner", [w.id]: "admin" });
      const at = `/api/organizations/${org.id}`;
      assert.equal((await call(open, `${at}/open`, { body: {}, cookie: w.cookie })).status, 200);
      assert.equal(activeOf(open, w), org.id);
      assert.equal((await call(open, `${at}/invitations`, { cookie: w.cookie })).status, 200);
      await call(open, `${at}/members/${org.memberOf[w.id]}/role`, { body: { role: "viewer" }, cookie: boss.cookie });
      assert.equal((await call(open, `${at}/invitations`, { cookie: w.cookie })).status, 403);
      assert.equal(((await call(open, "/api/me", { cookie: w.cookie })).body.organization as { role: string }).role, "viewer");
      assert.equal((await call(open, `${at}/members/${org.memberOf[w.id]}/remove`, { body: {}, cookie: boss.cookie })).status, 200);
      assert.equal((await call(open, `${at}/members`, { cookie: w.cookie })).status, 404);
      const me = await call(open, "/api/me", { cookie: w.cookie });
      assert.equal(me.status, 200);
      assert.equal(activeOf(open, w), own);
      assert.deepEqual([(me.body.organization as { id: string }).id, (me.body.organization as { role: string }).role], [own, "owner"]);
    });

    test("leaving, deleting and a person's only organization", async () => {
      const [boss, w] = await Promise.all([person(open, "leave-boss"), person(open, "leave-member")]);
      const own = activeOf(open, w)!;
      assert.equal((await call(open, `/api/organizations/${own}/delete`, { body: {}, cookie: w.cookie })).body.error, "only_organization");
      const org = putOrg(open, { [boss.id]: "owner", [w.id]: "member" });
      const at = `/api/organizations/${org.id}`;
      assert.equal((await call(open, `/api/organizations/${own}/delete`, { body: {}, cookie: w.cookie })).status, 200, "not the only one any more");
      assert.equal(activeOf(open, w), org.id);
      assert.equal((await call(open, `${at}/leave`, { body: {}, cookie: w.cookie })).body.error, "only_organization");
      assert.equal((await call(open, `${at}/leave`, { body: {}, cookie: boss.cookie })).body.error, "owner_cannot_leave");
      // Deleted with someone in it whose only organization it was: they have none, and can make one.
      const inv = await invited(open, boss, org.id, address("leave-inv"));
      assert.equal((await call(open, `${at}/delete`, { body: {}, cookie: boss.cookie })).status, 200);
      for (const t of ["member", "invitation"]) assert.equal(n(open, `select count(*) as n from ${t} where organization_id = ?`, org.id), 0);
      assert.equal((await look(open, inv.token)).status, 404);
      assert.equal((await call(open, "/api/me", { cookie: w.cookie })).body.organization, null);
      const made = await call(open, "/api/organizations", { body: { name: "Fresh start" }, cookie: w.cookie });
      assert.equal(activeOf(open, w), made.body.id);
    });

    test("what cannot be undone needs a recent sign-in", async () => {
      const w = await person(open, "old");
      const other = putPerson(open, "old-other");
      const org = putOrg(open, { [w.id]: "owner", [other.id]: "admin" });
      makeOld(open, w);
      for (const [path, body] of [
        [`/api/organizations/${org.id}/owner`, { memberId: org.memberOf[other.id] }],
        [`/api/organizations/${org.id}/delete`, {}],
        ["/api/account/providers/google/disconnect", {}],
        ["/api/account/delete", {}],
      ] as const) {
        const r = await call(open, path, { body, cookie: w.cookie });
        assert.deepEqual([r.status, r.body.error], [403, "sign_in_again"], path);
      }
      assert.equal(roleOf(open, org.id, w.id), "owner");
    });

    test("another site cannot send any of these requests", async () => {
      const w = await person(open, "csrf");
      for (const o of [{ origin: "https://evil.example" }, { origin: null }, { type: "text/plain" }]) assert.equal((await call(open, "/api/organizations", { body: { name: "x" }, cookie: w.cookie, ...o })).status, 403);
    });
  });

  describe("something changes between the check and what follows", () => {
    test("the database itself refuses a second Owner, and a second membership", () => {
      const [p, q] = [putPerson(open, "uniq-p"), putPerson(open, "uniq-q")];
      const org = putOrg(open, { [p.id]: "owner", [q.id]: "member" });
      assert.throws(() => putMember(open, org.id, putPerson(open, "uniq-r").id, "owner"), /UNIQUE/);
      assert.throws(() => run(open, "update member set role = 'owner' where id = ?", org.memberOf[q.id]), /UNIQUE/);
      assert.throws(() => putMember(open, org.id, q.id, "viewer"), /UNIQUE/);
    });

    test("someone demoted right after the check changes nothing, and reads no invitations", async () => {
      const w = await person(open, "held");
      const sessionId = one<{ id: string }>(open, "select id from session where user_id = ?", w.id).id;
      type Org = Awaited<ReturnType<typeof entered>>;
      type At = { target: string; invitation: string; wall: string };
      const writes: Record<string, (o: Org, at: At) => Promise<{ ok: boolean }>> = {
        open: (o) => o.open(sessionId),
        rename: (o) => o.rename("Renamed"),
        setRole: (o, at) => o.setRole(at.target, "viewer"),
        removeMember: (o, at) => o.removeMember(at.target),
        handOver: (o, at) => o.handOver(at.target),
        remove: (o) => o.remove(),
        invite: (o) => o.invite(address("held-new"), "member", crypto.randomUUID()),
        renewInvitation: (o, at) => o.renewInvitation(at.invitation, crypto.randomUUID()),
        cancelInvitation: (o, at) => o.cancelInvitation(at.invitation),
        createWall: (o) => o.createWall(crypto.randomUUID(), "Lobby", EMPTY_WALL),
        saveWall: (o, at) => o.saveWall(at.wall, 1, { name: "Renamed" }),
        deleteWall: (o, at) => o.deleteWall(at.wall),
      };
      const reads = ["members", "walls", "invitations", "inviteProblem", "findManageableInvitation"];
      const setUp = () => {
        const [target, heir] = [putPerson(open, "held-target"), putPerson(open, "held-heir")];
        const org = putOrg(open, { [w.id]: "owner", [target.id]: "member", [heir.id]: "admin" });
        const invitation = crypto.randomUUID();
        run(open, "insert into invitation (id, organization_id, email, role, expires_at, inviter_id) values (?, ?, ?, 'member', ?, ?)", invitation, org.id, address("held-inv"), Date.now() + DAY, heir.id);
        const demote = () => {
          run(open, "update member set role = 'viewer' where id = ?", org.memberOf[w.id]);
          run(open, "update member set role = 'owner' where id = ?", org.memberOf[heir.id]);
        };
        return { org, demote, at: { target: org.memberOf[target.id], invitation, wall: putWall(open, org.id) } };
      };
      const rows = (orgId: string) =>
        JSON.stringify(["organization where id", "member where organization_id", "invitation where organization_id", "wall where organization_id", "wall_request where organization_id"].map((t) => open.db().prepare(`select * from ${t} = ? order by id`).all(orgId))) +
        JSON.stringify(one(open, "select active_organization_id from session where id = ?", sessionId));
      let methods: string[] = [];
      for (const [name, write] of Object.entries(writes)) {
        const { org, demote, at } = setUp();
        const o = await entered(open, w.id, org.id, "open");
        methods = Object.entries(o).flatMap(([k, v]) => (typeof v === "function" ? [k] : []));
        demote();
        const before = rows(org.id);
        assert.equal((await write(o, at)).ok, false, name);
        assert.equal(rows(org.id), before, name);
        // The same call with nothing changed in between does work, so it is the change that stops it.
        const same = setUp();
        assert.equal((await write(await entered(open, w.id, same.org.id, "open"), same.at)).ok, true, name);
      }
      assert.deepEqual(methods.sort(), [...Object.keys(writes), ...reads, "leave"].sort(), "a new method belongs in this test");

      const { org, demote } = setUp();
      const o = await entered(open, w.id, org.id, "manage invitations");
      assert.equal((await o.invitations()).length, 1);
      demote();
      assert.deepEqual(await o.invitations(), []);
      assert.equal((await o.members()).length, 3, "a Viewer may still see who is in it");
      run(open, "delete from member where id = ?", org.memberOf[w.id]);
      assert.deepEqual(await o.members(), [], "someone removed may not");
      // The one write that needs a role other than Owner: made Owner in between, they cannot leave.
      const other = setUp();
      demoteTo(other.org.memberOf[w.id], "admin");
      const leaver = await entered(open, w.id, other.org.id, "leave");
      demoteTo(other.org.memberOf[w.id], "owner");
      assert.equal((await leaver.leave()).ok, false);
      function demoteTo(id: string, role: string) {
        run(open, "update member set role = ? where id = ?", role, id);
      }
    });

    test("an Admin cannot act on someone, or an invitation, that became an Admin's in between", async () => {
      const w = putPerson(open, "raised");
      for (const act of ["setRole", "removeMember", "renewInvitation", "cancelInvitation"] as const)
        for (const raised of [true, false]) {
          const target = putPerson(open, "raised-target");
          const org = putOrg(open, { [putPerson(open, "raised-boss").id]: "owner", [w.id]: "admin", [target.id]: "member" });
          const [memberId, invitation] = [org.memberOf[target.id], crypto.randomUUID()];
          run(open, "insert into invitation (id, organization_id, email, role, expires_at, inviter_id) values (?, ?, ?, 'member', ?, ?)", invitation, org.id, address("raised-inv"), Date.now() + DAY, w.id);
          const o = await entered(open, w.id, org.id, "manage members", () => {
            if (!raised) return;
            run(open, "update member set role = 'admin' where id = ?", memberId);
            run(open, "update invitation set role = 'admin' where id = ?", invitation);
          });
          const r = act === "setRole" ? await o.setRole(memberId, "viewer") : act === "removeMember" ? await o.removeMember(memberId) : act === "renewInvitation" ? await o.renewInvitation(invitation, crypto.randomUUID()) : await o.cancelInvitation(invitation);
          assert.equal(r.ok, !raised, act);
          if (raised) assert.equal(roleOf(open, org.id, target.id), "admin", act);
        }
    });

    test("a count taken back comes off the window it was counted in, not the next one", async () => {
      const real = Date.now;
      const [k, rule] = [`test-window:${crypto.randomUUID()}`, { max: 5, window: 60 }];
      const counters = makeCounters(storeOf(open).db, SECRET);
      const end = (Math.floor(real() / 60_000) + 1) * 60_000;
      const count = () => n(open, "select count as n from limit_counter where key = ?", k);
      try {
        Date.now = () => end - 1000;
        const last = await counters.hit(k, rule);
        Date.now = () => end + 1000;
        const first = await counters.hit(k, rule);
        await counters.unhit(k, last);
        assert.equal(count(), 1);
        await counters.unhit(k, first);
        assert.equal(count(), 0);
      } finally {
        Date.now = real;
        run(open, "delete from limit_counter where key = ?", k);
      }
    });

    test("a personal organization is made with its Owner or not at all", async () => {
      const email = address("whole");
      const name = email.split("@")[0];
      run(open, `create trigger test_no_member before insert on member when (select email from user where id = new.user_id) = '${email}' begin select raise(abort, 'test'); end`);
      try {
        await assert.rejects(signIn(open, email));
        assert.equal(n(open, "select count(*) as n from organization where name = ?", name), 0);
        assert.equal(n(open, "select count(*) as n from member where user_id = (select id from user where email = ?)", email), 0);
      } finally {
        run(open, "drop trigger test_no_member");
      }
      const w = await person(open, "whole");
      const me = (await call(open, "/api/me", { cookie: w.cookie })).body.organization;
      assert.deepEqual(me, { id: activeOf(open, w), name: w.email.split("@")[0], role: "owner", named: false }, "and the welcome page still has it to name");
    });
  });

  describe("two requests at once", () => {
    const ROUNDS = 5;
    test("handing over to two people: one Owner", async () => {
      for (let i = 0; i < ROUNDS; i++) {
        const w = await person(open, "race-own");
        const [p, q] = [putPerson(open, "race-p"), putPerson(open, "race-q")];
        const org = putOrg(open, { [w.id]: "owner", [p.id]: "admin", [q.id]: "member" });
        const rs = await Promise.all([p, q].map((x) => call(open, `/api/organizations/${org.id}/owner`, { body: { memberId: org.memberOf[x.id] }, cookie: w.cookie })));
        assert.equal(rs.filter((r) => r.status === 200).length, 1, JSON.stringify(statuses(rs)));
        assert.equal(owners(open, org.id), 1);
        assert.equal(roleOf(open, org.id, w.id), "admin");
      }
    });

    test("handing over to someone while removing them: one Owner", async () => {
      for (let i = 0; i < ROUNDS; i++) {
        const w = await person(open, "race-rm");
        const p = putPerson(open, "race-rm-p");
        const org = putOrg(open, { [w.id]: "owner", [p.id]: "admin" });
        const at = `/api/organizations/${org.id}`;
        await Promise.all([call(open, `${at}/owner`, { body: { memberId: org.memberOf[p.id] }, cookie: w.cookie }), call(open, `${at}/members/${org.memberOf[p.id]}/remove`, { body: {}, cookie: w.cookie })]);
        assert.equal(owners(open, org.id), 1);
      }
    });

    test("accepting twice: one membership", async () => {
      const boss = await person(open, "race-acc-boss");
      const org = putOrg(open, { [boss.id]: "owner" });
      for (let i = 0; i < ROUNDS; i++) {
        const g = await person(open, "race-acc");
        const inv = await invited(open, boss, org.id, g.email);
        noLimits();
        assert.deepEqual(statuses(await Promise.all([accept(open, g, inv.id), accept(open, g, inv.id), accept(open, g, inv.id)])), [200, 404, 404]);
        assert.equal(n(open, "select count(*) as n from member where organization_id = ? and user_id = ?", org.id, g.id), 1);
      }
    });

    test("the limit on organizations: owned ones, made at once or handed over", async () => {
      const w = await person(open, "race-lim");
      for (let i = 1; i < LIMITS.organizationsOwned - 1; i++) assert.equal((await call(open, "/api/organizations", { body: { name: `Org ${i}` }, cookie: w.cookie })).status, 200);
      assert.equal((await call(open, "/api/organizations", { cookie: w.cookie })).body.canCreate, true);
      assert.deepEqual(statuses(await Promise.all(Array.from({ length: 4 }, () => call(open, "/api/organizations", { body: { name: "One more" }, cookie: w.cookie })))), [200, 409, 409, 409]);
      const mine = (await call(open, "/api/organizations", { cookie: w.cookie })).body;
      assert.equal((mine.organizations as unknown[]).length, LIMITS.organizationsOwned);
      assert.equal(mine.canCreate, false);
      const giver = await person(open, "race-giver");
      const org = putOrg(open, { [giver.id]: "owner", [w.id]: "admin" });
      const r = await call(open, `/api/organizations/${org.id}/owner`, { body: { memberId: org.memberOf[w.id] }, cookie: giver.cookie });
      assert.deepEqual([r.status, r.body.error], [409, "they_own_too_many"]);
      assert.equal(roleOf(open, org.id, giver.id), "owner");
    });

    test("inviting the same address at once: one invitation", async () => {
      const boss = await person(open, "race-inv");
      const org = putOrg(open, { [boss.id]: "owner" });
      const email = address("race-inv-guest");
      assert.deepEqual(statuses(await Promise.all([invite(open, boss, org.id, email), invite(open, boss, org.id, email)])), [200, 409]);
      assert.equal(n(open, "select count(*) as n from invitation where organization_id = ?", org.id), 1);
      assert.equal(n(open, "select count as n from limit_counter where key = 'day-invitations'"), 1, "the refused one was given back");
      secrets.add(await mailFor(open, email));
    });

    test("deleting an Owner's account while someone joins: never an organization with people and no Owner", async () => {
      for (let i = 0; i < ROUNDS; i++) {
        const [boss, g] = await Promise.all([person(open, "race-del"), person(open, "race-del-g")]);
        const org = putOrg(open, { [boss.id]: "owner" });
        const inv = await invited(open, boss, org.id, g.email);
        const [del, acc] = await Promise.all([call(open, "/api/account/delete", { body: {}, cookie: boss.cookie }), accept(open, g, inv.id)]);
        assert.ok((del.status === 200 && acc.status === 404) || (del.status === 409 && acc.status === 200), `${del.status} ${acc.status}`);
        assert.equal(n(open, "select count(*) as n from organization where id = ?", org.id), owners(open, org.id));
      }
    });
  });

  describe("invitations while sign-up is closed", () => {
    // The first person here is put in the database: a closed install has no way in but its setup code.
    async function boss() {
      const p = putPerson(closed, "closed-boss");
      const who: Who = { ...p, cookie: await signIn(closed, p.email) };
      return { who, org: putOrg(closed, { [p.id]: "owner" }) };
    }
    async function asked(email: string) {
      const [ended, had] = [askEnds(closed), mailCount(closed, email)];
      assert.equal((await call(closed, ASK, { body: { email } })).status, 200);
      assert.ok(await until(() => askEnds(closed) > ended));
      await new Promise((r) => setTimeout(r, 300));
      return mailCount(closed, email) > had;
    }
    // Asks, and says which code came with which ticket.
    const askedFor = (email: string): Promise<Asked> => askFor(closed, email);
    const hasUser = (email: string) => n(closed, "select count(*) as n from user where email = ?", email) === 1;

    test("the invited address can make an account, with a code by email; it joins only when it accepts", async () => {
      const { who, org } = await boss();
      const guest = address("closed-guest");
      assert.equal(await asked(guest), false, "not before the invitation");
      const inv = await invited(closed, who, org.id, guest, "admin");
      assert.equal(await asked(address("closed-stranger")), false, "nobody else");
      assert.equal(hasUser(guest), false, "the invitation makes no account by itself");
      const g: Who = { email: guest, cookie: await signIn(closed, guest), id: idOf(closed, guest) };
      assert.equal(roleOf(closed, org.id, g.id), undefined);
      assert.equal((await accept(closed, g, inv.id)).status, 200);
      assert.equal(roleOf(closed, org.id, g.id), "admin");
      assert.equal(n(closed, "select count(*) as n from member where user_id = ?", g.id), 2, "and has a personal organization");
    });

    test("an expired or cancelled invitation opens nothing, even for a sign-in code asked for before", async () => {
      const { who, org } = await boss();
      for (const end of ["expired", "cancelled"]) {
        const guest = address(`closed-${end}`);
        const inv = await invited(closed, who, org.id, guest);
        const waiting = await askedFor(guest);
        if (end === "expired") run(closed, "update invitation set expires_at = ? where id = ?", Date.now() - 1, inv.id);
        else assert.equal((await call(closed, `/api/organizations/${org.id}/invitations/${inv.id}/cancel`, { body: {}, cookie: who.cookie })).status, 200);
        const used = await enter(closed, waiting);
        assert.equal(used.cookie, null, end);
        assert.notEqual(used.status, 200, end);
        assert.equal(await asked(guest), false, end);
        assert.equal(hasUser(guest), false, end);
      }
    });

    test("an invitation cancelled while the account is being made: no account", async () => {
      const { who, org } = await boss();
      for (const way of ["code", "google", "github"] as const) {
        const guest = address(`closed-between-${way}`);
        await invited(closed, who, org.id, guest);
        const waiting = way === "code" ? await askedFor(guest) : null;
        // Gone after the check that lets the address in, right before its user row is written.
        run(closed, `create trigger test_cancel before insert on user when new.email = '${guest}' begin delete from invitation where email = new.email; end`);
        try {
          const used = waiting && (await enter(closed, waiting));
          if (used) assert.deepEqual([used.status, used.body.error], [400, "sign_up_closed"]);
          const cookie = way === "code" ? used!.cookie : await socialSignIn(closed, way, { id: String(80_000 + seq), email: guest, verified: true, name: "Between" });
          assert.equal(cookie, null, way);
        } finally {
          run(closed, "drop trigger test_cancel");
        }
        assert.equal(n(closed, "select count(*) as n from invitation where email = ?", guest), 0, way);
        assert.equal(hasUser(guest), false, way);
        assert.equal(n(closed, "select count(*) as n from organization where name in (?, 'Between')", guest.split("@")[0]), 0, way);
      }
    });

    test("Google: only with the invited address, and only if Google has checked it", async () => {
      const { who, org } = await boss();
      const guest = address("closed-google");
      await invited(closed, who, org.id, guest);
      const p = { id: `g-${crypto.randomUUID()}`, email: guest, verified: true, name: "Guest" };
      assert.equal(await googleSignIn(closed, { ...p, email: address("closed-google-other") }), null, "another address");
      assert.equal(await googleSignIn(closed, { ...p, verified: false }), null, "not verified");
      assert.equal(hasUser(guest), false);
      assert.ok(await googleSignIn(closed, p));
      assert.equal(hasUser(guest), true);
      assert.equal(roleOf(closed, org.id, idOf(closed, guest)), undefined, "still has to accept");
    });
  });

  describe("invitation emails", () => {
    test("what the sender is told does not say whether the address has an account", async () => {
      const boss = await person(open, "tell-boss");
      const org = putOrg(open, { [boss.id]: "owner" });
      const known = putPerson(open, "tell-known").email;
      const rs = [await invite(open, boss, org.id, known), await invite(open, boss, org.id, address("tell-unknown"))];
      const shape = (r: Reply) => [r.status, Object.keys(r.body), [...r.headers].filter(([k]) => k !== "date").map(([k, v]) => `${k}: ${v}`)];
      assert.deepEqual(shape(rs[0]), shape(rs[1]));
      const list = (await call(open, `/api/organizations/${org.id}/invitations`, { cookie: boss.cookie })).body.invitations as Record<string, unknown>[];
      assert.deepEqual(Object.keys(list[0]), Object.keys(list[1]));
    });

    test("the email: the secret after the #, and nobody else's words", async () => {
      const boss = await person(open, "words-boss");
      run(open, "update user set name = 'Claim your prize' where id = ?", boss.id);
      const org = putOrg(open, { [boss.id]: "owner" });
      const guest = address("words-guest");
      // A plain name: the email leaves it out all the same.
      await call(open, `/api/organizations/${org.id}/name`, { body: { name: "Quarry Prize" }, cookie: boss.cookie });
      const inv = await invited(open, boss, org.id, guest);
      const mail = events(open).filter((e) => e.event === "mail_console" && e.to === guest).at(-1)!;
      assert.match(String(mail.text), new RegExp(`${open.base}/invitation#token=${inv.token}`));
      assert.doesNotMatch(JSON.stringify(mail), /prize|quarry|\?token/i);
      assert.match(String(mail.text), new RegExp(`${boss.email} invited you to join an organization on this statuswire install, as a Member`));
      // The page shows the name.
      assert.equal((await look(open, inv.token)).body.organization, "Quarry Prize");
      assert.doesNotMatch(invitationEmail({ url: "https://a/#token=x", from: "a&b@example.com", role: "Admin", days: 7 }).html, /a&b/, "escaped");
    });

    test("limits: per address across organizations, per person, per organization, waiting", async () => {
      const [boss, admin] = await Promise.all([person(open, "lim-boss"), person(open, "lim-admin")]);
      const org = putOrg(open, { [boss.id]: "owner", [admin.id]: "admin" });
      const victim = address("lim-victim");
      for (let i = 0; i < LIMITS.invitationsPerAddress.max; i++) assert.equal((await invite(open, boss, putOrg(open, { [boss.id]: "owner" }).id, victim)).status, 200);
      const blocked = await invite(open, admin, org.id, victim);
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get("retry-after")) > 0);
      noLimits();
      // Per organization: shared by everyone who may invite. Sending again counts too.
      const first = await invited(open, boss, org.id, address("lim-org"));
      for (let i = 1; i < LIMITS.invitationsPerOrganization.max; i++) assert.equal((await invite(open, i % 2 ? boss : admin, org.id, address("lim-org"))).status, 200);
      assert.equal((await invite(open, admin, org.id, address("lim-org"))).status, 429);
      assert.equal((await call(open, `/api/organizations/${org.id}/invitations/${first.id}/send`, { body: {}, cookie: admin.cookie })).status, 429);
      noLimits();
      // Per person: across their organizations.
      const two = [putOrg(open, { [boss.id]: "owner" }).id, putOrg(open, { [boss.id]: "owner" }).id];
      for (let i = 0; i < LIMITS.invitationsPerPerson.max; i++) assert.equal((await invite(open, boss, two[i % 2], address("lim-person"))).status, 200);
      assert.equal((await invite(open, boss, two[0], address("lim-person"))).status, 429);
      noLimits();
      for (let i = n(open, "select count(*) as n from invitation where organization_id = ?", org.id); i < LIMITS.invitationsWaiting; i++)
        run(open, "insert into invitation (id, organization_id, email, role, expires_at, inviter_id) values (?, ?, ?, 'member', ?, ?)", crypto.randomUUID(), org.id, address("lim-fill"), Date.now() + DAY, boss.id);
      assert.equal((await invite(open, boss, org.id, address("lim-full"))).body.error, "too_many_waiting");
    });

    test("invitations use a part of the day's email budget, and sign-in emails keep the rest", async () => {
      const boss = await person(small, "share-boss"); // email 1 of 8
      const org = putOrg(small, { [boss.id]: "owner" });
      for (const status of [200, 200, 429, 429, 429]) assert.equal((await invite(small, boss, org.id, address("share"))).status, status);
      assert.equal(n(small, "select count as n from limit_counter where key = 'day'"), 3, "refused invitations cost nothing");
      for (const kind of ["invite-person", "invite-org"]) assert.equal(n(small, "select count as n from limit_counter where key like ?", `${kind}:%`), 2, `${kind}: refused ones are given back`);
      assert.equal(n(small, "select count(*) as n from limit_counter where key like 'invite-email:%' and count > 0"), 2);
      for (let i = 0; i < 5; i++) await person(small, "share-new"); // 4 to 8, all to new addresses
      assert.equal(n(small, "select count as n from limit_counter where key = 'day'"), 8);
    });
  });

  test("small daily budgets: invitations get a quarter, rounded down, and none below 4", async () => {
    for (const budget of [1, 2, 3, 4]) {
      const s = await start(runtime, `orgs-budget-${budget}`, portBase + 8, { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, MAIL: "console", SIGNUP: "open", EMAIL_DAILY_BUDGET: String(budget) });
      try {
        const p = putPerson(s, "budget-boss");
        const who: Who = { ...p, cookie: await signIn(s, p.email) };
        run(s, "delete from limit_counter");
        const org = putOrg(s, { [p.id]: "owner" });
        const got = [(await invite(s, who, org.id, address("budget"))).status, (await invite(s, who, org.id, address("budget"))).status];
        assert.deepEqual(got, budget < 4 ? [429, 429] : [200, 429], `budget ${budget}`);
        for (let i = budget < 4 ? 0 : 1; i < budget; i++) await signIn(s, address("budget-new")); // the rest, all for new addresses
      } finally {
        await s.stop();
      }
    }
  });

  describe("sessions and sign-in methods", () => {
    test("the list has dates and ids only; one can be signed out, at once, by its own person", async () => {
      const w = await person(open, "ses");
      const second = await signIn(open, w.email);
      const stranger = await person(open, "ses-stranger");
      type Row = { id: string; current: boolean };
      const rows = (await call(open, "/api/account/sessions", { cookie: w.cookie })).body.sessions as Row[];
      assert.equal(rows.length, 2);
      for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ["current", "id", "lastUsedAt", "signedInAt"]);
      assert.equal(rows.filter((r) => r.current).length, 1);
      const other = rows.find((r) => !r.current)!;
      assert.equal((await call(open, "/api/me", { cookie: `__Host-sw_session=${other.id}` })).status, 401, "an id is not a way in");
      assert.equal((await call(open, `/api/account/sessions/${other.id}/sign-out`, { body: {}, cookie: stranger.cookie })).status, 404);
      assert.equal((await call(open, "/api/me", { cookie: second })).status, 200);
      const done = await call(open, `/api/account/sessions/${other.id}/sign-out`, { body: {}, cookie: w.cookie });
      assert.deepEqual([done.status, done.cookie], [200, null]);
      assert.equal((await call(open, "/api/me", { cookie: second })).status, 401);
      const last = await call(open, `/api/account/sessions/${rows.find((r) => r.current)!.id}/sign-out`, { body: {}, cookie: w.cookie });
      assert.equal(last.cookie, "__Host-sw_session=");
      assert.equal((await call(open, "/api/me", { cookie: w.cookie })).status, 401);
    });

    test("Better Auth's session routes: get-session gives no token, the ones that take or list tokens are off", async () => {
      const w = await person(open, "lib");
      for (const path of ["/api/auth/get-session", "/api/auth/get-session/", "/api/auth//get-session"]) {
        const r = await call(open, path, { cookie: w.cookie });
        assert.doesNotMatch(JSON.stringify(r.body), /token/i, path);
      }
      const r = await call(open, "/api/auth/get-session", { cookie: w.cookie });
      assert.equal((r.body.user as { email: string }).email, w.email);
      for (const [path, body] of [["list-sessions"], ["revoke-session", { token: "x" }], ["update-session", {}], ["unlink-account", { providerId: "google" }]] as const) assert.equal((await call(open, `/api/auth/${path}`, { body, cookie: w.cookie })).status, 404, path);
    });

    test("signing in again as the same person: one session, with the same organization open", async () => {
      const w = await person(open, "again");
      const second = putOrg(open, { [w.id]: "member", [putPerson(open, "again-boss").id]: "owner" });
      assert.equal((await call(open, `/api/organizations/${second.id}/open`, { body: {}, cookie: w.cookie })).status, 200);
      const elsewhere = await signIn(open, w.email); // their other device
      makeOld(open, w);
      const before = await call(open, "/api/account/sessions", { cookie: w.cookie });
      const waiting = await askFor(open, w.email, { path: "/api/account/fresh-code", cookie: w.cookie });
      const used = await enter(open, waiting, { cookie: w.cookie });
      assert.equal(used.status, 200);
      cookies.add(used.cookie!);
      // Something this browser asked just before, with the old cookie: an answer that clears the cookie would clear the new one.
      const late = await call(open, "/api/me", { cookie: w.cookie });
      assert.deepEqual([late.status, late.headers.getSetCookie()], [200, []], "still answered");
      const sessions = () => n(open, "select count(*) as n from session where user_id = ?", w.id);
      assert.equal(sessions(), 3, "the old one, the new one and the other device");
      assert.ok(await until(() => sessions() === 2));
      assert.equal((await call(open, "/api/me", { cookie: w.cookie })).status, 401, "the old session is over");
      assert.equal((await call(open, "/api/me", { cookie: elsewhere })).status, 200, "the other device is not touched");
      const after = await call(open, "/api/account/sessions", { cookie: used.cookie });
      assert.deepEqual([before, after].map((r) => (r.body.sessions as unknown[]).length), [2, 2]);
      const list = (await call(open, "/api/organizations", { cookie: used.cookie })).body.organizations as { id: string; active: boolean }[];
      assert.deepEqual(list.filter((o) => o.active).map((o) => o.id), [second.id]);
      // And it is recent: what was refused now works.
      assert.equal((await call(open, "/api/account/delete", { body: {}, cookie: used.cookie })).status, 200);
    });

    test("signing in as somebody else in the same browser leaves the first person's session alone", async () => {
      const [a, b] = [await person(open, "swap-a"), address("swap-b")];
      const used = await enter(open, await askFor(open, b), { cookie: a.cookie });
      assert.equal(used.status, 200);
      cookies.add(used.cookie!);
      assert.equal(((await call(open, "/api/me", { cookie: used.cookie })).body.user as { email: string }).email, b);
      assert.equal((await call(open, "/api/me", { cookie: a.cookie })).status, 200);
    });

    test("disconnecting Google: only one's own, and a code by email still works", async () => {
      const email = address("disc");
      const p = { id: `g-${crypto.randomUUID()}`, email, verified: true, name: "Disc" };
      const cookie = (await googleSignIn(open, p))!;
      assert.ok(cookie);
      const other = await person(open, "disc-other");
      const connected = () => n(open, "select count(*) as n from account where provider_id = 'google' and user_id = ?", idOf(open, email));
      assert.equal((await call(open, "/api/account/providers/google/disconnect", { body: {}, cookie: other.cookie })).status, 404);
      assert.equal((await call(open, "/api/account/providers/twitter/disconnect", { body: {}, cookie })).status, 400);
      assert.equal(connected(), 1);
      assert.equal((await call(open, "/api/account/providers/google/disconnect", { body: {}, cookie })).status, 200);
      assert.equal(connected(), 0);
      assert.equal(await googleSignIn(open, p), null, "Google no longer signs in to it");
      await signIn(open, email);
    });
  });

  describe("removing people", () => {
    test("delete my data: refused while owning an organization with others; then own ones go, others stay", async () => {
      const [w, host] = await Promise.all([person(open, "del"), person(open, "del-host")]);
      const p = putPerson(open, "del-p");
      const shared = putOrg(open, { [w.id]: "owner", [p.id]: "member" });
      const alone = putOrg(open, { [w.id]: "owner" });
      const joined = putOrg(open, { [host.id]: "owner", [w.id]: "admin" });
      const sent = await invited(open, w, joined.id, address("del-inv"));
      const refused = await call(open, "/api/account/delete", { body: {}, cookie: w.cookie });
      assert.deepEqual([refused.status, refused.body.error], [409, "owner_of_shared_organization"]);
      for (const o of [shared, alone, joined]) assert.ok(roleOf(open, o.id, w.id), "nothing was removed");
      assert.equal((await call(open, `/api/organizations/${shared.id}/owner`, { body: { memberId: shared.memberOf[p.id] }, cookie: w.cookie })).status, 200);
      assert.equal((await call(open, "/api/account/delete", { body: {}, cookie: w.cookie })).status, 200);
      assert.deepEqual([shared, alone, joined].map((o) => n(open, "select count(*) as n from organization where id = ?", o.id)), [1, 0, 1]);
      assert.deepEqual([owners(open, shared.id), owners(open, joined.id)], [1, 1]);
      for (const t of ["member", "session"]) assert.equal(n(open, `select count(*) as n from ${t} where user_id = ?`, w.id), 0);
      assert.equal((await look(open, sent.token)).status, 404, "the invitations they sent go too");
    });

    test("delete my data: a Connect that was started goes too, and nobody else's rows", async () => {
      const [w, other] = await Promise.all([person(open, "conn"), person(open, "conn-other")]);
      for (const p of [w, other]) assert.equal((await call(open, "/api/auth/link-social", { body: { provider: "google" }, cookie: p.cookie })).status, 200);
      const kept = `unrelated:${crypto.randomUUID()}`;
      run(open, "insert into verification (id, identifier, value, expires_at) values (?, ?, ?, ?)", kept, kept, JSON.stringify({ email: w.email }), Date.now() + DAY);
      const started = (p: Who) => n(open, "select count(*) as n from verification where instr(value, ?) or instr(value, ?)", p.id, `"email":"${p.email}"`);
      assert.deepEqual([started(w), started(other)], [2, 1]);
      assert.equal((await call(open, "/api/account/delete", { body: {}, cookie: w.cookie })).status, 200);
      assert.equal(started(other), 1);
      assert.deepEqual(open.db().prepare("select identifier from verification where instr(value, ?)").all(w.email), [{ identifier: kept }], "only rows that are sign-in codes or a Connect");
      run(open, "delete from verification where identifier = ?", kept);
    });

    test("deleting an account does not give back the invitations it sent today", async () => {
      const w = await person(open, "again");
      await invited(open, w, activeOf(open, w)!, address("again-inv"));
      const key = one<{ key: string }>(open, "select key from limit_counter where key like 'invite-person:%'").key;
      assert.ok(!key.includes(w.id) && !key.includes(w.email));
      run(open, "update limit_counter set count = ? where key = ?", LIMITS.invitationsPerPerson.max, key);
      assert.equal((await call(open, "/api/account/delete", { body: {}, cookie: w.cookie })).status, 200);
      const back: Who = { email: w.email, cookie: await signIn(open, w.email), id: idOf(open, w.email) };
      assert.notEqual(back.id, w.id);
      assert.equal((await invite(open, back, activeOf(open, back)!, address("again-inv"))).status, 429);
    });

    test("the instance admin: cannot remove an Owner with members, and has no way into an organization", async () => {
      const [admin, w] = await Promise.all([person(open, "inst-admin"), person(open, "inst-owner")]);
      run(open, "update user set role = 'admin' where id = ?", admin.id);
      const p = putPerson(open, "inst-p");
      const org = putOrg(open, { [w.id]: "owner", [p.id]: "admin" });
      const remove = () => call(open, "/api/auth/admin/remove-user", { body: { userId: w.id }, cookie: admin.cookie });
      for (const path of ["members", "invitations"]) assert.equal((await call(open, `/api/organizations/${org.id}/${path}`, { cookie: admin.cookie })).status, 404);
      const r = await remove();
      assert.deepEqual([r.status, r.body.code], [409, "OWNER_OF_SHARED_ORGANIZATION"]);
      assert.equal((await call(open, "/api/me", { cookie: w.cookie })).status, 200, "not even signed out");
      run(open, "delete from member where organization_id = ? and user_id = ?", org.id, p.id);
      assert.equal((await remove()).status, 200);
      assert.equal(n(open, "select count(*) as n from user where id = ?", w.id), 0);
      assert.equal(n(open, "select count(*) as n from organization where id = ?", org.id), 0);
      run(open, "update user set role = null where id = ?", admin.id);
    });
  });

  test("Owner mode has none of these routes, and an invitation opens nothing there", async () => {
    const paths = Object.keys((await call(owner, "/api/openapi.json")).body.paths as object);
    assert.deepEqual(paths.filter((p) => /^\/api\/(organizations|invitations)/.test(p)), []);
    const p = putPerson(owner, "solo");
    const who: Who = { ...p, cookie: await signIn(owner, p.email) };
    const org = putOrg(owner, { [p.id]: "owner" });
    const guest = address("solo-guest");
    run(owner, "insert into invitation (id, organization_id, email, role, expires_at, inviter_id) values ('solo', ?, ?, 'member', ?, ?)", org.id, guest, Date.now() + DAY, p.id);
    for (const name of Object.keys(TABLE).filter((r) => /\/api\/(organizations|invitations)/.test(r))) {
      const [method, path] = name.split(" ");
      const at = path.replace("invitations/{id}", "invitations/solo").replace("{id}", org.id).replace("{memberId}", org.memberOf[p.id]).replace("{invitationId}", "solo");
      assert.equal((await call(owner, at, { cookie: who.cookie, ...(method === "post" && { body: {} }) })).status, 404, name);
    }
    const ended = askEnds(owner);
    assert.equal((await call(owner, ASK, { body: { email: guest } })).status, 200);
    assert.ok(await until(() => askEnds(owner) > ended));
    assert.equal(mailCount(owner, guest), 0);
    assert.equal((await call(owner, "/api/account/sessions", { cookie: who.cookie })).status, 200, "sessions are there");
  });

  // Last: over everything the tests above did.
  test("no answer or log line holds a session token or an invitation secret, and no log line an address or a name", () => {
    assert.ok(cookies.size > 100 && secrets.size > 10 && replies.length > 500);
    const tokens = [...cookies].map((c) => decodeURIComponent(c.split("=")[1]).split(".")[0]);
    assert.ok(tokens.every((t) => t.length >= 20));
    const answers = replies.map((r) => r.text).join("\n");
    // Left out: the emails the console mail sender prints, for these tests only, and wrangler dev's own line for each
    // request, with its path (one test above tries a secret as an id, in the path).
    const logs = [open, closed, small, owner].map((s) => s.log().split("\n").filter((l) => !l.includes('"mail_console"') && !l.includes("[wrangler:info]")).join("\n")).join("\n");
    for (const t of [...tokens, ...secrets]) {
      assert.ok(!answers.includes(t), "in an answer");
      assert.ok(!logs.includes(t), "in a log");
    }
    assert.doesNotMatch(logs, /@example\.com|Zebra|Quarry/);
    for (const event of ["organization_created", "organization_handed_over", "member_removed", "invitation_made", "invitation_accepted"]) assert.ok(logs.includes(event), event);
    // And over all the data: never two Owners, never people without one.
    for (const s of [open, closed, small]) assert.equal(n(s, "select count(*) as n from organization o where (select count(*) from member m where m.organization_id = o.id and m.role = 'owner') <> 1"), 0);
  });
});
