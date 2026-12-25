// Browsers, tabs, a clock and a network that exist only here, around the page's real code (lib/walls.ts, lib/wall-sync.ts,
// lib/answers.ts, components/sign-out.ts) and the real routes on a real database in memory. A minute passes in no time, an
// answer can be late or lost, and a tab can be hidden, asleep, closed or gone. For test/walls/sync.check.ts.
import { AsyncLocalStorage } from "node:async_hooks";
import { OpenAPIHono } from "@hono/zod-openapi";
import Database from "better-sqlite3";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { addOrganizationRoutes } from "../../server/organization-routes.ts";
import { makeOrganizations } from "../../server/organizations.ts";
import * as schema from "../../server/schema.ts";
import { addWallRoutes } from "../../server/wall-routes.ts";
import type { Saved } from "../../lib/walls.ts";
import { mount } from "./react.ts";

// ---------- the clock ----------

const here = new AsyncLocalStorage<Tab | undefined>();
export const cur = () => here.getStore()!;
type Timer = { at: number; n: number; f: () => unknown; tab?: Tab; every?: number; net?: boolean };
const timers = new Map<number, Timer>();
let [now, seq] = [1_800_000_000_000, 0];
const plan = (ms: number, f: () => unknown, more: Partial<Timer> = {}) => (timers.set(++seq, { at: now + Math.max(ms, 0), n: seq, f, tab: here.getStore(), ...more }), seq);
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
};
export async function run(ms: number) {
  const end = now + ms;
  for (await settle(); ; await settle()) {
    const next = [...timers].reduce<[number, Timer] | null>((a, b) => (b[1].at > end || (a && (a[1].at < b[1].at || (a[1].at === b[1].at && a[1].n < b[1].n))) ? a : b), null);
    if (!next) break;
    const [id, t] = next;
    now = Math.max(now, t.at);
    if (t.every && !t.tab?.closed) t.at += t.every;
    else timers.delete(id);
    if (t.tab?.closed && !t.net) continue;
    if (t.tab?.asleep && !t.net && t.every) continue;
    if (t.tab?.asleep && !t.net) t.tab.missed.push(t);
    else await here.run(t.tab, async () => void (t.net ? await t.f() : t.f()));
  }
  now = end;
}

// ---------- browsers and tabs ----------

export type Toast = { title: string; description?: string; actionProps?: { children: string; onClick: () => void }; onClose?: () => void };
type Lock = { tab: Tab; f: () => Promise<unknown>; ok: (x: unknown) => void; no: (e: unknown) => void };

export class Browser {
  store = new Map<string, string>();
  tabs: Tab[] = [];
  cookie: string | null = null;
  room = Infinity; // for localStorage, in characters
  reads: string[] = []; // the keys read
  told: Toast[] = []; // every message its tabs have shown
  #held: Lock | null = null;
  #waiting: Lock[] = [];
  name: string;
  constructor(name: string) {
    this.name = name;
  }

  request(_: string, options: { signal?: AbortSignal; steal?: boolean }, f: () => Promise<unknown>) {
    return new Promise((ok, no) => {
      const mine = { tab: cur(), f, ok, no };
      if (options.steal) {
        this.#held?.no(new DOMException("stolen", "AbortError"));
        this.#grant(mine);
        return;
      }
      this.#waiting.push(mine);
      options.signal?.addEventListener("abort", () => {
        if (!this.#waiting.includes(mine)) return;
        this.#waiting = this.#waiting.filter((w) => w !== mine);
        no(new DOMException("waited", "TimeoutError"));
      });
      this.next();
    });
  }
  #grant(lock: Lock) {
    this.#held = lock;
    const done = () => void (this.#held === lock && ((this.#held = null), this.next()));
    const begin = () => lock.f().then(lock.ok, lock.no).finally(done);
    here.run(lock.tab, () => void plan(0, begin));
  }
  next() {
    if (this.#held?.tab.closed) this.#held = null;
    this.#waiting = this.#waiting.filter((w) => !w.tab.closed);
    if (!this.#held && this.#waiting.length) this.#grant(this.#waiting.shift()!);
  }
}

type Listener = (e: unknown) => void;
let opened = 0;
export class Tab {
  toasts: Toast[] = [];
  closed = false;
  asleep = false; // as a browser puts a tab in the background to sleep: nothing in it runs, and it keeps what it holds
  missed: Timer[] = [];
  visibilityState = "visible";
  listeners = { window: new Map<string, Set<Listener>>(), document: new Map<string, Set<Listener>>() };
  #id = ++opened;
  b: Browser;
  walls!: typeof import("../../lib/walls.ts");
  sync!: typeof import("../../lib/wall-sync.ts");
  store!: typeof import("../../lib/wall-store.ts");
  leave!: typeof import("../../components/sign-out.ts");
  answers!: typeof import("../../lib/answers.ts");
  constructor(b: Browser) {
    this.b = b;
  }

  // asks: false for a page that has nothing to do with the person's walls (a view link, an embed).
  static async open(b: Browser, asks = true) {
    const t = new Tab(b);
    const load = (path: string) => import(`${new URL(path, import.meta.url).pathname}?tab=t${t.#id}`);
    await here.run(t, async () => {
      t.walls = await load("../../lib/walls.ts");
      t.sync = await load("../../lib/wall-sync.ts");
      t.store = await load("../../lib/wall-store.ts");
      t.leave = await load("../../components/sign-out.ts");
      t.answers = await load("../../lib/answers.ts");
      b.tabs.push(t); // now that there is something in it to use
      if (!asks) return;
      mount(t.sync.useWallsInStep);
    });
    return t;
  }
  do<R>(f: (t: Tab) => R): R {
    return here.run(this, () => f(this));
  }
  fire(on: "window" | "document", type: string, key?: string, newValue?: string | null) {
    if (this.asleep) return void this.missed.push({ at: 0, n: 0, tab: this, f: () => this.fire(on, type, key, newValue) });
    this.do(() => [...(this.listeners[on].get(type) ?? [])].forEach((f) => f({ type, key, newValue })));
  }
  show(visible: boolean) {
    this.visibilityState = visible ? "visible" : "hidden";
    this.fire("document", "visibilitychange");
  }
  wake() {
    this.asleep = false;
    for (const t of this.missed.splice(0)) plan(0, t.f, { tab: this });
  }
  // crash: without the chance to send anything.
  close(crash = false) {
    if (this.closed) return;
    if (!crash) this.show(false);
    this.closed = true;
    this.b.tabs = this.b.tabs.filter((t) => t !== this);
    this.b.next();
  }

  // Something on the page that shows an answer of the server's: a sidebar, a settings screen. Returns what it shows now.
  shows(path: string) {
    let now: unknown;
    this.do(() => mount(() => (now = this.answers.useAnswer(path).data)));
    return () => now;
  }

  // ---------- what a person does in it ----------

  get page() {
    return this.do((t) => t.walls.loadWalls()?.walls ?? null);
  }
  get line() {
    return this.do((t) => t.sync.unsavedLine());
  }
  add(name: string, contents: Partial<Saved>, id = this.do((t) => t.walls.newId())) {
    this.do((t) => t.walls.change((s) => t.walls.update(t.walls.create(s, name, id), id, { ids: [], custom: [], ...contents })));
    return id;
  }
  put(service: string, on = true, wall = this.page![0].id) {
    this.do((t) => t.store.changeWall(wall, (s) => t.store.withVendor(s, service, on)));
  }
}

const on = (map: Tab["listeners"]["window"], type: string, f: Listener) => void (map.get(type) ?? map.set(type, new Set()).get(type)!).add(f);
const storage = {
  getItem: (k: string) => (cur().b.reads.push(k), cur().b.store.get(k) ?? null),
  setItem(k: string, v: string) {
    const { b } = cur();
    const used = [...b.store].reduce((n, [x, y]) => n + (x === k ? 0 : y.length), v.length);
    if (used > b.room) throw new DOMException("full", "QuotaExceededError");
    b.store.set(k, v);
    tellOthers(k);
  },
  removeItem: (k: string) => void (cur().b.store.delete(k) && tellOthers(k)),
};
const tellOthers = (key: string, b = cur().b, me: Tab | undefined = cur()) => {
  const is = b.store.get(key) ?? null;
  b.tabs.forEach((t) => t !== me && plan(1, () => t.closed || t.fire("window", "storage", key, is), { tab: undefined }));
};

export const unhandled: unknown[] = [];
export function pretendToBeABrowser() {
  const define = (name: string, get: () => unknown) => Object.defineProperty(globalThis, name, { get, configurable: true });
  process.on("unhandledRejection", (e) => unhandled.push(e));
  Date.now = () => now;
  let ids = 0;
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`; // so that a seed always gives the same run
  AbortSignal.timeout = (ms) => {
    const c = new AbortController();
    plan(ms, () => c.abort());
    return c.signal;
  };
  Object.assign(globalThis, {
    setTimeout: (f: () => void, ms = 0) => plan(ms, f),
    setInterval: (f: () => void, ms = 0) => plan(ms, f, { every: ms }),
    clearTimeout: (id: number) => timers.delete(id),
    clearInterval: (id: number) => timers.delete(id),
    addEventListener: (type: string, f: Listener) => on(cur().listeners.window, type, f),
    removeEventListener: (type: string, f: Listener) => cur().listeners.window.get(type)?.delete(f),
    dispatchEvent: (e: Event) => cur().fire("window", e.type),
    fetch: request,
  });
  define("localStorage", () => storage);
  define("navigator", () => ({ locks: cur().b }));
  define("document", () => ({
    visibilityState: cur().visibilityState,
    addEventListener: (type: string, f: Listener) => on(cur().listeners.document, type, f),
    removeEventListener: (type: string, f: Listener) => cur().listeners.document.get(type)?.delete(f),
  }));
}

// ---------- the network ----------

// up, down: how long each way takes. lost: on the way there, on the way back, a server that fails (500), or a yes whose
// body is cut off.
export type Fate = { up?: number; down?: number; lost?: "up" | "down" | "500" | "body" };
type Options = { method: string; body?: string; keepalive?: boolean; signal?: AbortSignal };
export const net = {
  fate: (() => ({})) as (path: string, o: Options, tab: Tab) => Fate,
  server: null as unknown as Server,
};
function request(path: string, o: Options) {
  const tab = cur();
  const { cookie } = tab.b;
  const { up = 50, down = 50, lost } = net.fate(path, o, tab);
  return new Promise((ok, no) => {
    o.signal?.addEventListener("abort", () => no(new Error("gave up")));
    const back = (f: () => void) => plan(down, () => void (tab.asleep ? tab.missed.push({ at: 0, n: 0, tab, f }) : tab.closed || f()), { tab, net: true });
    if (lost === "up") return back(() => no(new Error("lost")));
    const go = async () => {
      if (tab.closed && !o.keepalive) return;
      const r = lost === "500" ? { status: 500, text: "{}" } : await net.server.handle(path, o, cookie);
      const answer = { ok: r.status < 400, status: r.status, json: async () => JSON.parse(lost === "body" ? r.text.slice(0, -5) : r.text) };
      back(() => (lost === "down" ? no(new Error("lost")) : ok(answer)));
    };
    plan(up, go, { tab, net: true });
  });
}

// ---------- the server ----------

export type Server = ReturnType<typeof makeServer>;
export type Kept = { id: string; org: string; name: string; contents: Saved; version: number };
export function makeServer() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const orm = drizzle(sqlite, { schema });
  migrate(orm, { migrationsFolder: new URL("../../server/migrations", import.meta.url).pathname });
  const atomic = async (statements: SQL[]) => orm.transaction((tx) => statements.map((s) => tx.run(s).changes));
  const orgs = makeOrganizations({ db: orm as never, atomic });
  const app = new OpenAPIHono();
  const all = <T>(q: string, ...x: unknown[]) => sqlite.prepare(q).all(...x) as T[];
  // The cookie is the session's id.
  const session = (cookie: string | null | undefined) => all<{ who: string; org: string }>("SELECT user_id AS who, active_organization_id AS org FROM session WHERE id = ?", cookie ?? "")[0];
  const cookieOf = (c: { req: { header: (k: string) => string | undefined } }) => c.req.header("cookie") ?? "";
  addWallRoutes(
    app,
    addOrganizationRoutes(app, {
      orgs,
      person: async (c: never) => {
        const s = session(cookieOf(c));
        return s ? { userId: s.who, email: `${s.who}@example.com`, sessionId: cookieOf(c), activeId: s.org, fresh: true } : null;
      },
    } as unknown as Parameters<typeof addOrganizationRoutes>[1]),
  );
  const mine = (who: string) => all<{ id: string; name: string; role: string }>("SELECT o.id, o.name, m.role FROM member m JOIN organization o ON o.id = m.organization_id WHERE m.user_id = ? ORDER BY o.id", who);
  app.get("/api/me", (c) => {
    const s = session(cookieOf(c));
    if (!s) return c.json({ error: "signed_out" }, 401);
    const o = mine(s.who).find((x) => x.id === s.org) ?? mine(s.who)[0] ?? null;
    return c.json({ user: { id: s.who }, organization: o });
  });
  app.get("/api/whose", (c) => c.json({ by: session(cookieOf(c))?.who }));
  app.post("/api/auth/sign-out", (c) => (sqlite.prepare("DELETE FROM session WHERE id = ?").run(cookieOf(c)), c.json({ success: true })));

  let n = 0;
  return {
    sqlite,
    // Every change that was taken, as it was asked for: by whose session, and to which organization.
    taken: [] as { by: string; path: string; body: { userId: string; contents?: Saved; name?: string } }[],
    organization(id: string, name: string, members: Record<string, string>) {
      sqlite.prepare("INSERT INTO organization (id, name, slug, created_at) VALUES (?, ?, ?, ?)").run(id, name, id, now);
      for (const [who, role] of Object.entries(members)) {
        sqlite.prepare("INSERT OR IGNORE INTO user (id, name, email) VALUES (?, ?, ?)").run(who, who, `${who}@example.com`);
        sqlite.prepare("INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)").run(`${id} ${who}`, id, who, role, now);
      }
    },
    signIn(b: Browser, who: string, org: string) {
      b.cookie = `c${++n}`;
      b.store.set("statuswire:used-sign-in", "1"); // as the sign-in page does, in a tab of its own
      tellOthers("statuswire:used-sign-in", b, undefined);
      sqlite.prepare("INSERT INTO session (id, token, expires_at, updated_at, user_id, active_organization_id) VALUES (?, ?, ?, ?, ?, ?)").run(b.cookie, b.cookie, now + 1e10, now, who, org);
    },
    walls: (org: string) => all<Kept & { contents: string }>("SELECT id, name, contents, version FROM wall WHERE organization_id = ? ORDER BY created_at, id", org).map((w): Kept => ({ ...w, org, contents: JSON.parse(w.contents) })),
    // In short: "Name[github,stripe] Other[]".
    list(org: string) {
      return this.walls(org).map((w) => `${w.name}[${[...w.contents.ids, ...w.contents.custom.map((f) => f.name)]}]`).join(" ");
    },
    async handle(path: string, o: Options, cookie: string | null) {
      const print = console.log;
      console.log = () => {}; // the server's own log
      const by = session(cookie)?.who ?? "";
      const r = await app.request(path, { method: o.method, headers: { "content-type": "application/json", ...(cookie && { cookie }) }, body: o.body });
      const text = await r.text();
      console.log = print;
      if (r.ok && o.body && path.includes("/walls")) this.taken.push({ by, path, body: JSON.parse(o.body) });
      return { status: r.status, text };
    },
  };
}
