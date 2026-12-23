// The accounts server, end to end, on one runtime: RUNTIME=node (SQLite file) or RUNTIME=worker (wrangler dev, local
// D1). Needs the accounts build first: MODE=accounts pnpm build:static. Run: pnpm test:accounts
// Mail goes to the server log (MAIL=console); Google and GitHub are the stub in stub-oauth.ts. Chrome must be installed.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Agent as HttpAgent, request as httpRequest, type Server as HttpServer } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { askEnds, call, events, freshIp, logSince, mailCount, mailFor, type Runtime, SECRET, seen, type Server, signIn, signInTo, start, until } from "./harness.ts";
import { type Person, startStub } from "./stub-oauth.ts";
import { LIMITS } from "../../server/limits.ts";

const runtime = (process.env.RUNTIME ?? "node") as Runtime;
const portBase = runtime === "node" ? 3620 : 3630;
const STUB = 3640;
const stubUrl = `http://localhost:${STUB}`;
const shots = process.env.SCREENSHOTS; // a folder: when set, the sign-in and account pages are photographed there

let stub: HttpServer;
let open: Server; // sign-up open, Google and GitHub on, Turnstile off
let closed: Server; // sign-up closed, a small daily email budget
let guarded: Server; // Turnstile on, checked by the stub (the answer "pass" passes)
let browser: Browser;

const common = { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, MAIL: "console", STUB_URL: stubUrl };

before(async () => {
  stub = await startStub(STUB);
  [open, closed, guarded] = await Promise.all([
    start(runtime, "open", portBase, { ...common, SIGNUP: "open", GOOGLE_CLIENT_ID: "test-google", GOOGLE_CLIENT_SECRET: "test-google-secret", GITHUB_CLIENT_ID: "test-github", GITHUB_CLIENT_SECRET: "test-github-secret" }),
    start(runtime, "closed", portBase + 2, { ...common, SIGNUP: "closed", EMAIL_DAILY_BUDGET: "6" }),
    start(runtime, "guarded", portBase + 4, { ...common, SIGNUP: "open", TURNSTILE_SITE_KEY: "test-site-key", TURNSTILE_SECRET_KEY: "test-secret-key" }),
  ]);
  browser = await chromium.launch({ channel: "chrome", headless: true });
});

after(async () => {
  await browser?.close();
  await Promise.all([open?.stop(), closed?.stop(), guarded?.stop()]);
  stub?.close();
});

const nextPerson = (p: Person) => fetch(`${stubUrl}/control`, { method: "POST", body: JSON.stringify(p) });
const userCount = (s: Server, email: string) => (s.db().prepare("select count(*) as n from user where email = ?").get(email) as { n: number }).n;
type OrgRow = { id: string; name: string; slug: string; metadata: string | null };
const orgOf = (s: Server, email: string) =>
  s.db().prepare("select o.id, o.name, o.slug, o.metadata from organization o join member m on m.organization_id = o.id join user u on u.id = m.user_id where u.email = ? and m.role = 'owner'").get(email) as OrgRow;
const named = (o: OrgRow) => JSON.parse(o.metadata ?? "{}").named === true;
const cookieOf = async (ctx: BrowserContext) => (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
const idOf = (s: Server, email: string) => (s.db().prepare("select id from user where email = ?").get(email) as { id: string }).id;
const count = (s: Server, query: string, ...args: unknown[]) => (s.db().prepare(query).get(...args) as { n: number }).n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAGIC = "/api/auth/sign-in/magic-link";
const turnstileAsked = async () => ((await (await fetch(`${stubUrl}/turnstile/count`)).json()) as { turnstileAsked: number }).turnstileAsked;

// Someone signed in and then made instance admin by hand, as the setup code would.
async function makeAdmin(s: Server, email: string) {
  const cookie = await signIn(s, email);
  s.db().prepare("update user set role = 'admin' where email = ?").run(email);
  return cookie;
}

// A browser that only talks to this install and the stub: the wall's own calls to status feeds are cut off, and the
// two sign-in pages of Google and GitHub are answered by the stub.
async function newContext(s: Server, opts: { dark?: boolean; width?: number } = {}): Promise<BrowserContext> {
  // Each browser is its own visitor, with its own address for the limits (see CLIENT_IP_HEADER in harness.ts).
  const ctx = await browser.newContext({ colorScheme: opts.dark ? "dark" : "light", viewport: { width: opts.width ?? 1280, height: 860 }, extraHTTPHeaders: { "x-test-ip": freshIp() } });
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === s.base || url.origin === stubUrl) return route.continue();
    if (url.href.startsWith("https://accounts.google.com/o/oauth2/v2/auth")) return route.fulfill({ status: 302, headers: { location: `${stubUrl}/google/authorize${url.search}` } });
    if (url.href.startsWith("https://github.com/login/oauth/authorize")) return route.fulfill({ status: 302, headers: { location: `${stubUrl}/github/authorize${url.search}` } });
    return route.abort();
  });
  return ctx;
}

// Sign in with an emailed link, starting from `from` (the sign-in page, or one with ?next=). Returns where it landed.
async function linkSignIn(s: Server, page: Page, email: string, from = "/sign-in"): Promise<URL> {
  if (from !== "here") await page.goto(`${s.base}${from}`);
  const before = mailCount(s, email);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await page.getByText("Check your email").waitFor();
  const token = await mailFor(s, email, before);
  await page.goto(`${s.base}/sign-in/link#token=${encodeURIComponent(token)}`);
  // The page says which address the link signs in as before anything is pressed (a forwarded link shows someone
  // else's address).
  await page.getByText(email).waitFor();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname !== "/sign-in/link");
  return new URL(page.url());
}

// Sign in, skip the welcome page if it shows, and open the account page.
async function browserSignIn(s: Server, page: Page, email: string) {
  if ((await linkSignIn(s, page, email)).pathname === "/welcome") {
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForURL(`${s.base}/`);
  }
  await page.goto(`${s.base}/account`);
  await page.getByText(email).first().waitFor();
}

describe(`accounts on ${runtime}`, () => {
  describe("in a real browser", () => {
    test("email link: sign in, the sidebar shows it, sign out", async () => {
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await browserSignIn(open, page, "browser@example.com");
      // The scanner-proof page took the token out of the address bar.
      assert.equal(new URL(page.url()).hash, "");
      await page.goto(`${open.base}/`);
      // The signed-in person sits at the foot of the sidebar (components/shell-account.tsx), named by their email.
      await page.getByRole("button", { name: /browser@example\.com/ }).waitFor();
      assert.equal(await page.getByRole("link", { name: "Sign in" }).count(), 0, "signed in, nothing offers Sign in");
      await page.getByRole("button", { name: /browser@example\.com/ }).click();
      await page.getByRole("menuitem", { name: "Sign out" }).click();
      // The build has sign-up closed (pnpm test:accounts), as the hosted wall does. Signed out, "Sign in" is back in the
      // wall's header and at the foot of the sidebar, and the person is gone from both.
      await page.locator("header").getByRole("link", { name: "Sign in" }).waitFor();
      await page.locator("[data-slot=sidebar-footer]").getByRole("link", { name: "Sign in" }).waitFor();
      assert.equal(await page.getByRole("button", { name: /browser@example\.com/ }).count(), 0);
      assert.equal((await call(open, "/api/me", { cookie: (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") })).status, 401);
      await ctx.close();
    });

    test("sign out everywhere ends the other device's session too", async () => {
      const a = await newContext(open);
      const b = await newContext(open);
      const pa = await a.newPage();
      const pb = await b.newPage();
      await browserSignIn(open, pa, "two-devices@example.com");
      await browserSignIn(open, pb, "two-devices@example.com");
      await pa.getByRole("button", { name: "Sign out everywhere" }).click();
      await pa.waitForURL(`${open.base}/sign-in`);
      await pb.reload();
      await pb.getByText("You are signed out.").waitFor();
      await Promise.all([a.close(), b.close()]);
    });

    test("delete my data removes the person and their organization", async () => {
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await browserSignIn(open, page, "leaving@example.com");
      assert.equal(userCount(open, "leaving@example.com"), 1);
      await page.getByRole("button", { name: "Delete my data" }).click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page.getByText("Your data is deleted.").waitFor();
      assert.equal(userCount(open, "leaving@example.com"), 0);
      const db = open.db();
      assert.equal((db.prepare("select count(*) as n from organization where id not in (select organization_id from member)").get() as { n: number }).n, 0);
      await ctx.close();
    });

    for (const provider of ["google", "github"] as const) {
      test(`${provider} through the stub provider signs a new person in`, async () => {
        const email = `${provider}-user@example.com`;
        await nextPerson({ id: provider === "google" ? "g-100" : "100", email, verified: true, name: "Pat Example" });
        const ctx = await newContext(open);
        const page = await ctx.newPage();
        await page.goto(`${open.base}/sign-in`);
        await page.getByRole("button", { name: provider === "google" ? "Continue with Google" : "Continue with GitHub" }).click();
        // First time: the welcome page, with the organization named after the person.
        await page.waitForURL(`${open.base}/welcome`);
        assert.equal(await page.getByLabel("Organization name").inputValue(), "Pat Example");
        await page.getByLabel("Organization name").fill(`${provider} team`);
        await page.getByRole("button", { name: "Continue" }).click();
        await page.waitForURL(`${open.base}/`);
        assert.equal(orgOf(open, email).name, `${provider} team`);
        // Every later sign-in goes straight to the wall.
        const again = await newContext(open);
        const p2 = await again.newPage();
        await p2.goto(`${open.base}/sign-in`);
        await p2.getByRole("button", { name: provider === "google" ? "Continue with Google" : "Continue with GitHub" }).click();
        await p2.waitForURL(`${open.base}/`);
        assert.equal((await call(open, "/api/me", { cookie: await cookieOf(again) })).status, 200);
        await again.close();
        const account = open.db().prepare("select access_token, refresh_token, id_token from account where provider_id = ?").get(provider) as Record<string, unknown>;
        assert.deepEqual(account, { access_token: null, refresh_token: null, id_token: null }, "no provider tokens are kept");
        const user = open.db().prepare("select image from user where email = ?").get(email) as { image: string | null };
        assert.equal(user.image, null, "no picture address is kept");
        await ctx.close();
      });
    }

    test("first sign-in: the welcome page; Continue renames the organization and lands on the wall", async () => {
      const email = "first-time@example.com";
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      assert.equal((await linkSignIn(open, page, email)).pathname, "/welcome");
      const before = orgOf(open, email);
      assert.equal(await page.getByLabel("Organization name").inputValue(), "first-time", "pre-filled with the name it was given");
      await page.getByLabel("Organization name").fill("  Acme Ops  ");
      await page.getByRole("button", { name: "Continue" }).click();
      await page.waitForURL(`${open.base}/`);
      const after = orgOf(open, email);
      assert.equal(after.name, "Acme Ops");
      assert.equal(after.slug, before.slug, "the slug is not changed");
      assert.ok(named(after));
      const me = await call(open, "/api/me", { cookie: await cookieOf(ctx) });
      assert.deepEqual(me.body.organization, { name: "Acme Ops", role: "owner", named: true });
      // The welcome page does not show again, even when opened by hand.
      await page.goto(`${open.base}/welcome`);
      await page.waitForURL(`${open.base}/`);
      await ctx.close();
    });

    test("Skip keeps the name and lands on the wall; the next sign-in goes straight to the wall", async () => {
      const email = "skipper@example.com";
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      assert.equal((await linkSignIn(open, page, email)).pathname, "/welcome");
      await page.getByRole("button", { name: "Skip for now" }).click();
      await page.waitForURL(`${open.base}/`);
      const org = orgOf(open, email);
      assert.equal(org.name, "skipper");
      assert.ok(named(org));
      const again = await newContext(open);
      const p2 = await again.newPage();
      const landed = await linkSignIn(open, p2, email);
      assert.equal(landed.href, `${open.base}/`);
      await Promise.all([ctx.close(), again.close()]);
    });

    test("sent to sign in from a page: back to that page, through the welcome page the first time", async () => {
      const email = "returner@example.com";
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await page.goto(`${open.base}/account`);
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.waitForURL(`${open.base}/sign-in?next=%2Faccount`);
      const first = await linkSignIn(open, page, email, "here");
      assert.equal(first.pathname + first.search, "/welcome?next=%2Faccount");
      await page.getByRole("button", { name: "Skip for now" }).click();
      await page.waitForURL(`${open.base}/account`);
      await page.getByText(email).first().waitFor();
      // Signed out, sent to sign in from the account page again: straight back to it.
      const again = await newContext(open);
      const p2 = await again.newPage();
      const second = await linkSignIn(open, p2, email, "/sign-in?next=%2Faccount");
      assert.equal(second.href, `${open.base}/account`);
      await p2.getByText(email).first().waitFor();
      await Promise.all([ctx.close(), again.close()]);
    });

    test("screenshots of the sign-in and account pages", { skip: !shots }, async () => {
      const cookie = await signIn(open, "pat@example.com");
      await call(open, "/api/auth/update-user", { body: { name: "Pat Example" }, cookie });
      for (const dark of [false, true])
        for (const width of [1280, 390]) {
          const ctx = await newContext(open, { dark, width });
          const page = await ctx.newPage();
          const tag = `${dark ? "dark" : "light"}-${width}`;
          await page.goto(`${open.base}/sign-in`);
          await page.getByRole("button", { name: "Continue with GitHub" }).waitFor();
          await page.screenshot({ path: `${shots}/sign-in-${tag}.png`, fullPage: true });
          await browserSignIn(open, page, "pat@example.com");
          await page.screenshot({ path: `${shots}/account-${tag}.png`, fullPage: true });
          await ctx.close();
        }
    });

    test("screenshots of the welcome page", { skip: !shots }, async () => {
      for (const dark of [false, true])
        for (const width of [1280, 390]) {
          const tag = `${dark ? "dark" : "light"}-${width}`;
          const ctx = await newContext(open, { dark, width });
          const page = await ctx.newPage();
          assert.equal((await linkSignIn(open, page, `sam.${tag}@example.com`)).pathname, "/welcome");
          await page.getByRole("button", { name: "Continue" }).waitFor();
          await page.screenshot({ path: `${shots}/welcome-${tag}.png`, fullPage: true });
          await ctx.close();
        }
    });
  });

  describe("break-in attempts", () => {
    test("a used link does not work twice", async () => {
      const ip = freshIp();
      await call(open, "/api/auth/sign-in/magic-link", { body: { email: "once@example.com" }, ip });
      const token = await mailFor(open, "once@example.com");
      assert.equal((await call(open, "/api/sign-in/link", { body: { token }, ip })).status, 200);
      const again = await call(open, "/api/sign-in/link", { body: { token }, ip });
      assert.equal(again.status, 400);
      assert.equal(again.cookie, null);
    });

    test("an expired link does not work", async () => {
      const ip = freshIp();
      await call(open, "/api/auth/sign-in/magic-link", { body: { email: "late@example.com" }, ip });
      const token = await mailFor(open, "late@example.com");
      // Five minutes pass.
      open.db().prepare("update verification set expires_at = ? where value like '%late@example.com%'").run(Date.now() - 1000);
      const r = await call(open, "/api/sign-in/link", { body: { token }, ip });
      assert.equal(r.status, 400);
      assert.equal(r.cookie, null);
      assert.equal(userCount(open, "late@example.com"), 0);
    });

    test("a mail scanner that opens the link does not use it up", async () => {
      const ip = freshIp();
      await call(open, "/api/auth/sign-in/magic-link", { body: { email: "scanned@example.com" }, ip });
      const token = await mailFor(open, "scanned@example.com");
      // What a scanner does: fetch the address in the email (the token after # never reaches the server), and try the
      // library's own verify address with the token in the query.
      const page = await fetch(`${open.base}/sign-in/link#token=${token}`);
      assert.equal(page.status, 200);
      assert.equal((await call(open, `/api/auth/magic-link/verify?token=${token}&callbackURL=/account`)).status, 404);
      const r = await call(open, "/api/sign-in/link", { body: { token }, ip });
      assert.equal(r.status, 200, "the person can still use the link");
    });

    test("an unverified email from a provider cannot take over or create an account", async () => {
      await signIn(open, "victim@example.com");
      for (const email of ["victim@example.com", "unverified-new@example.com"]) {
        await nextPerson({ id: "666", email, verified: false, name: "Mallory" });
        const ctx = await newContext(open);
        const page = await ctx.newPage();
        await page.goto(`${open.base}/sign-in`);
        await page.getByRole("button", { name: "Continue with GitHub" }).click();
        await page.waitForURL((u) => u.pathname === "/sign-in" && u.searchParams.has("error"));
        await page.locator("[data-slot=alert]").waitFor();
        assert.equal((await call(open, "/api/me", { cookie: (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") })).status, 401);
        await ctx.close();
      }
      assert.equal(userCount(open, "unverified-new@example.com"), 0);
      assert.equal((open.db().prepare("select count(*) as n from account where provider_id = 'github' and account_id = '666'").get() as { n: number }).n, 0);
    });

    test("a verified provider email is not joined to an existing account by itself", async () => {
      await signIn(open, "existing@example.com");
      await nextPerson({ id: "g-777", email: "existing@example.com", verified: true, name: "Someone" });
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await page.goto(`${open.base}/sign-in`);
      await page.getByRole("button", { name: "Continue with Google" }).click();
      await page.waitForURL((u) => u.pathname === "/sign-in" && u.searchParams.has("error"));
      assert.equal((open.db().prepare("select count(*) as n from account where provider_id = 'google' and account_id = 'g-777'").get() as { n: number }).n, 0);
      await ctx.close();
    });

    test("with sign-up closed, a visitor gets the plain wall and a Sign in link: no account parts, no request to the server, no cookie", async () => {
      const ctx = await newContext(closed);
      const page = await ctx.newPage();
      const asked: string[] = [];
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (u.origin === closed.base && u.pathname.startsWith("/api/")) asked.push(u.pathname);
      });
      for (const path of ["/", "/walls", "/catalog", "/activity", "/alerts", "/map", "/settings"]) {
        await page.goto(`${closed.base}${path}`);
        const next = path === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(path)}`;
        const foot = page.locator("[data-slot=sidebar-footer]").getByRole("link", { name: "Sign in" });
        await foot.waitFor();
        assert.equal(await foot.getAttribute("href"), next, path);
        // The wall has it in its header too.
        if (path === "/") await page.locator("header").getByRole("link", { name: "Sign in" }).waitFor();
        assert.equal(await page.getByRole("link", { name: "Members" }).count(), 0, path);
        assert.equal(await page.getByText("Sign-in is off").count(), 0, path);
      }
      await page.waitForLoadState("networkidle");
      assert.deepEqual(asked, []);
      assert.deepEqual(await ctx.cookies(), []);
      // Not in wall mode or an embed.
      for (const path of ["/?wall=1", "/embed"]) {
        await page.goto(`${closed.base}${path}`);
        await page.waitForLoadState("networkidle");
        assert.equal(await page.getByRole("link", { name: "Sign in" }).count(), 0, path);
      }
      assert.deepEqual(asked, []);
      // Pressed, it opens the sign-in page, which says new accounts are not open. From then on this browser asks who is
      // signed in, and hides the account parts when the answer is nobody.
      await page.goto(`${closed.base}/`);
      await page.locator("header").getByRole("link", { name: "Sign in" }).click();
      await page.waitForURL(`${closed.base}/sign-in`);
      await page.getByLabel("Email address").waitFor();
      await page.getByText("New accounts are not open. The wall works without one.").waitFor();
      // The sign-in page asks who is signed in (to send them on) and which ways to sign in exist; from here on only the
      // wall's pages are counted.
      assert.deepEqual(asked.sort(), ["/api/me", "/api/sign-in/options"]);
      asked.length = 0;
      const once = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/me");
      await page.goto(`${closed.base}/`);
      await once;
      await page.locator("header").getByRole("link", { name: "Sign in" }).waitFor();
      assert.equal(await page.getByRole("link", { name: "Members" }).count(), 0);
      const again = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/me");
      await page.goto(`${closed.base}/catalog`);
      await again;
      await page.waitForLoadState("networkidle");
      assert.deepEqual(asked, ["/api/me", "/api/me"], "once per page load");
      await ctx.close();
    });

    test("Google first, refused, then an email link, with a wall tab open that already heard nobody is signed in", async () => {
      const email = "refused-first@example.com";
      const first = await newContext(open);
      await browserSignIn(open, await first.newPage(), email);
      const ctx = await newContext(open);
      // This browser has seen the sign-in page before, so its wall asks the server, hears 401, and stays open.
      const wall = await ctx.newPage();
      await wall.goto(`${open.base}/sign-in`);
      await wall.getByLabel("Email address").waitFor();
      const heard = wall.waitForResponse((r) => new URL(r.url()).pathname === "/api/me");
      await wall.goto(`${open.base}/`);
      assert.equal((await heard).status(), 401);
      await wall.locator("header").getByRole("link", { name: "Sign in" }).waitFor();

      const page = await ctx.newPage();
      await page.goto(`${open.base}/sign-in`);
      await nextPerson({ id: "g-refused", email, verified: true, name: "" });
      await page.getByRole("button", { name: "Continue with Google" }).click();
      await page.getByText("already has an account here").waitFor();
      // The emailed link opens a new tab, and ends on the account page, where Google can be connected.
      const before = mailCount(open, email);
      await page.getByLabel("Email address").fill(email);
      await page.getByRole("button", { name: "Email me a link" }).click();
      await page.getByText("Check your email").waitFor();
      const token = await mailFor(open, email, before);
      const link = await ctx.newPage();
      await link.goto(`${open.base}/sign-in/link#token=${encodeURIComponent(token)}`);
      await link.getByText(email).waitFor();
      await link.getByRole("button", { name: "Sign in" }).click();
      await link.waitForURL(`${open.base}/account`);
      await link.goto(`${open.base}/`);
      await link.getByRole("button", { name: /refused-first@example\.com/ }).waitFor();
      assert.equal(await link.getByRole("link", { name: "Sign in" }).count(), 0);
      // The tab left open still offers Sign in; pressed, it finds the session and comes straight back signed in.
      await wall.locator("header").getByRole("link", { name: "Sign in" }).click();
      await wall.getByRole("button", { name: /refused-first@example\.com/ }).waitFor();
      assert.equal(new URL(wall.url()).pathname, "/");
      await Promise.all([first.close(), ctx.close()]);
    });

    test("signing in while another tab has the wall open: the wall then shows the person, not Sign in", async () => {
      const email = "two-tabs@example.com";
      const google = async (page: Page, lands: string) => {
        await nextPerson({ id: "g-tabs", email, verified: true, name: "" });
        await page.getByRole("button", { name: "Continue with Google" }).click();
        await page.waitForURL(`${open.base}${lands}`);
      };
      // The first time ends on the welcome page; every later sign-in goes straight to the wall, as below.
      const first = await newContext(open);
      const p1 = await first.newPage();
      await p1.goto(`${open.base}/sign-in`);
      await google(p1, "/welcome");
      await p1.getByRole("button", { name: "Skip for now" }).click();
      await p1.waitForURL(`${open.base}/`);
      const ctx = await newContext(open);
      const wall = await ctx.newPage();
      await wall.goto(`${open.base}/`);
      await wall.locator("header").getByRole("link", { name: "Sign in" }).waitFor();
      // Opening the sign-in page makes the wall's tab ask who is signed in, and hear nobody.
      const heard = wall.waitForResponse((r) => new URL(r.url()).pathname === "/api/me");
      const page = await ctx.newPage();
      await page.goto(`${open.base}/sign-in`);
      assert.equal((await heard).status(), 401);
      await google(page, "/");
      await page.getByRole("button", { name: /two-tabs@example\.com/ }).waitFor();
      assert.equal(await page.getByRole("link", { name: "Sign in" }).count(), 0);
      await Promise.all([first.close(), ctx.close()]);
    });

    test("someone who signed up by email link connects Google on the account page, then signs in with it", async () => {
      const email = "connects@example.com";
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await browserSignIn(open, page, email);
      await nextPerson({ id: "g-connect", email, verified: true, name: "Connie" });
      await page.getByRole("button", { name: "Connect" }).first().click();
      // The page starts on /account and comes back to it: wait for Google to show as connected (email link is the other).
      await page.getByText("Connected", { exact: true }).nth(1).waitFor();
      assert.equal(count(open, "select count(*) as n from account where provider_id = 'google' and account_id = 'g-connect' and user_id = ?", idOf(open, email)), 1);
      // No token from Google is kept (auth.ts strips them).
      assert.equal(count(open, "select count(*) as n from account where provider_id = 'google' and (access_token is not null or refresh_token is not null or id_token is not null)"), 0);
      await nextPerson({ id: "g-connect", email, verified: true, name: "Connie" });
      const later = await newContext(open);
      const p2 = await later.newPage();
      await p2.goto(`${open.base}/sign-in`);
      await p2.getByRole("button", { name: "Continue with Google" }).click();
      await p2.waitForURL((u) => u.pathname !== "/sign-in" && !u.pathname.startsWith("/api/"));
      const me = await call(open, "/api/me", { cookie: await cookieOf(later) });
      assert.equal((me.body.user as { email: string }).email, email);
      assert.equal(userCount(open, email), 1);
      await Promise.all([ctx.close(), later.close()]);
    });

    test("connecting Google with a different email address is refused, and says so", async () => {
      const email = "keeps-own@example.com";
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      await browserSignIn(open, page, email);
      await nextPerson({ id: "g-other", email: "someone-else@example.com", verified: true, name: "Other" });
      await page.getByRole("button", { name: "Connect" }).first().click();
      await page.waitForURL((u) => u.pathname === "/account" && u.searchParams.get("error") === "email_does_not_match");
      await page.getByText("different email address").waitFor();
      assert.equal(count(open, "select count(*) as n from account where account_id = 'g-other'"), 0);
      await ctx.close();
    });

    test("connecting a sign-in needs a sign-in from the last 5 minutes, and only Google or GitHub", async () => {
      const email = "stale-connect@example.com";
      const cookie = await signIn(open, email);
      assert.equal((await call(open, "/api/auth/link-social", { body: { provider: "twitter" }, cookie })).status, 400);
      const fresh = await call(open, "/api/auth/link-social", { body: { provider: "github", callbackURL: "https://evil.example/", scopes: ["repo"], requestSignUp: true }, cookie });
      assert.equal(fresh.status, 200);
      const url = new URL(String(fresh.body.url));
      assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
      assert.doesNotMatch(url.searchParams.get("scope") ?? "", /repo/);
      open.db().prepare("update session set created_at = ? where user_id = (select id from user where email = ?)").run(Date.now() - 6 * 60_000, email);
      const stale = await call(open, "/api/auth/link-social", { body: { provider: "github" }, cookie });
      assert.equal(stale.status, 403);
      assert.equal(stale.body.error, "sign_in_again");
      assert.equal((await call(open, "/api/auth/link-social", { body: { provider: "github" } })).status, 401);
    });

    test("a Google or GitHub sign-in that fails its state check comes back to the sign-in page, not Better Auth's error page", async () => {
      for (const provider of ["github", "google"]) {
        const r = await call(open, `/api/auth/callback/${provider}?code=stub-code&state=forged`, { ip: freshIp() });
        assert.equal(r.status, 302, provider);
        assert.match(r.headers.get("location") ?? "", /^\/sign-in\?error=[a-z_]+$/, provider);
      }
      // Better Auth's own error page, which links to better-auth.com, sends the browser on to the sign-in page too.
      const page = await call(open, "/api/auth/error?error=state_mismatch");
      assert.equal(page.status, 302);
      assert.equal(page.headers.get("location"), "/sign-in?error=state_mismatch");
    });

    test("5 sign-in emails per address, then 429", async () => {
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await call(open, "/api/auth/sign-in/magic-link", { body: { email: "flood@example.com" }, ip: freshIp() })).status);
      assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
      await until(() => mailCount(open, "flood@example.com") >= 5); // the emails go out after the answers
      await sleep(300);
      assert.equal(mailCount(open, "flood@example.com"), 5);
    });

    test("20 sign-in emails per IP, then 429", async () => {
      const ip = freshIp();
      const codes = [];
      for (let i = 0; i < 21; i++) codes.push((await call(open, "/api/auth/sign-in/magic-link", { body: { email: `spray${i}@example.com` }, ip })).status);
      assert.deepEqual(codes, [...Array(20).fill(200), 429]);
    });

    test("Better Auth's own limit on every auth path is kept in the counter table", async () => {
      const ip = freshIp();
      // The counter windows are fixed and line up with the clock (counters.ts). Requests that run across a window's edge
      // are counted in two windows and never reach the limit, so start just after one opens.
      const windowMs = LIMITS.authRequestsPerIp.window * 1000;
      await sleep(windowMs - (Date.now() % windowMs) + 50);
      let status = 0;
      for (let i = 0; i < 101 && status !== 429; i++) status = (await call(open, "/api/auth/get-session", { ip })).status;
      assert.equal(status, 429);
    });

    test("a removed session is refused", async () => {
      const a = await signIn(open, "revoked@example.com");
      const b = await signIn(open, "revoked@example.com");
      assert.equal((await call(open, "/api/me", { cookie: b })).status, 200);
      assert.equal((await call(open, "/api/auth/revoke-sessions", { body: {}, cookie: a })).status, 200);
      assert.equal((await call(open, "/api/me", { cookie: a })).status, 401);
      assert.equal((await call(open, "/api/me", { cookie: b })).status, 401);
    });

    test("requests from another site, or not JSON, are refused", async () => {
      const cookie = await signIn(open, "csrf@example.com");
      const evil = await call(open, "/api/account/delete", { body: {}, cookie, origin: "https://statuswire.example" });
      assert.equal(evil.status, 403);
      const noOrigin = await call(open, "/api/auth/sign-out", { body: {}, cookie, origin: null });
      assert.equal(noOrigin.status, 403);
      const form = await call(open, "/api/account/delete", { body: "x=1", cookie, type: "application/x-www-form-urlencoded" });
      assert.equal(form.status, 403);
      assert.equal(userCount(open, "csrf@example.com"), 1);
      assert.equal((await call(open, "/api/me", { cookie })).status, 200);
    });

    test("delete my data needs a sign-in from the last 5 minutes", async () => {
      const cookie = await signIn(open, "stale@example.com");
      open.db().prepare("update session set created_at = ? where user_id = (select id from user where email = ?)").run(Date.now() - 6 * 60_000, "stale@example.com");
      const r = await call(open, "/api/account/delete", { body: {}, cookie });
      assert.equal(r.status, 403);
      assert.equal(r.body.error, "sign_in_again");
      assert.equal(userCount(open, "stale@example.com"), 1);
    });

    test("the session cookie is host-only, HttpOnly, Secure and SameSite=Lax", async () => {
      const ip = freshIp();
      await call(open, "/api/auth/sign-in/magic-link", { body: { email: "cookie@example.com" }, ip });
      const token = await mailFor(open, "cookie@example.com");
      const r = await call(open, "/api/sign-in/link", { body: { token }, ip });
      const set = r.headers.getSetCookie().find((c) => c.startsWith("__Host-sw_session="))!;
      assert.match(set, /; Path=\/(;|$)/);
      assert.match(set, /; HttpOnly/);
      assert.match(set, /; Secure/);
      assert.match(set, /; SameSite=Lax/);
      assert.doesNotMatch(set, /Domain=/i);
    });

    test("what is stored: hashed link tokens, no IP or browser string on sessions", async () => {
      await signIn(open, "stored@example.com");
      const sessions = open.db().prepare("select ip_address, user_agent from session where user_id = (select id from user where email = ?)").all("stored@example.com");
      for (const s of sessions) assert.deepEqual(s, { ip_address: null, user_agent: null });
      await call(open, "/api/auth/sign-in/magic-link", { body: { email: "stored@example.com" }, ip: freshIp() });
      const token = await mailFor(open, "stored@example.com", 1);
      const rows = open.db().prepare("select identifier from verification").all() as { identifier: string }[];
      assert.ok(!rows.some((r) => r.identifier.includes(token)), "the token itself is not in the database");
      const keys = open.db().prepare("select key from limit_counter").all() as { key: string }[];
      assert.ok(!keys.some((k) => k.key.includes("@") || k.key.includes("10.9.")), "counters hold no address or IP");
    });

    test("every new person gets a personal organization as its one Owner", async () => {
      await signIn(open, "owner@example.com");
      const rows = open.db().prepare("select m.role from member m join user u on u.id = m.user_id where u.email = ?").all("owner@example.com");
      assert.deepEqual(rows, [{ role: "owner" }]);
      const me = await call(open, "/api/me", { cookie: await signIn(open, "owner@example.com") });
      assert.equal((me.body.organization as { role: string }).role, "owner");
    });

    test("open redirect: a return path to another site is refused", async () => {
      // Someone already past the welcome page, so a refused path lands on the wall.
      const email = "redirect@example.com";
      const { cookie } = await signInTo(open, email);
      assert.equal((await call(open, "/api/organization/name", { body: { skip: true }, cookie })).status, 200);
      const bad = [
        "https://evil.example/",
        "//evil.example",
        "///evil.example",
        "/\\evil.example",
        "\\\\evil.example",
        "/\t/evil.example",
        "/%2F%2Fevil.example",
        "/%5Cevil.example",
        "javascript:alert(1)",
        "http:evil.example",
        "evil.example",
        "",
      ];
      for (const next of bad) {
        const r = await call(open, `/api/sign-in/next?next=${encodeURIComponent(next)}`, { cookie });
        assert.equal(r.status, 302, next);
        const to = new URL(r.headers.get("location")!, open.base);
        assert.equal(to.href, `${open.base}/`, `${JSON.stringify(next)} went to ${r.headers.get("location")}`);
      }
      // The same rule on the email link, which answers with the page to go to.
      for (const next of ["//evil.example", "https://evil.example/", "/\\evil.example"]) assert.equal((await signInTo(open, email, next)).next, "/", next);
      // A path on this site is kept, query included; first-timers go through the welcome page with it.
      const ok = await call(open, `/api/sign-in/next?next=${encodeURIComponent("/account?tab=1")}`, { cookie });
      assert.equal(ok.headers.get("location"), "/account?tab=1");
      assert.equal((await signInTo(open, "redirect-new@example.com", "//evil.example")).next, "/welcome");
      assert.equal((await signInTo(open, "redirect-new2@example.com", "/account")).next, "/welcome?next=%2Faccount");
      // Not signed in: to the sign-in page, whatever next says.
      assert.equal((await call(open, "/api/sign-in/next?next=%2F%2Fevil.example")).headers.get("location"), "/sign-in");
    });

    test("open redirect: the welcome page does not follow a return path to another site", async () => {
      const ctx = await newContext(open);
      const page = await ctx.newPage();
      assert.equal((await linkSignIn(open, page, "welcome-redirect@example.com")).pathname, "/welcome");
      await page.goto(`${open.base}/welcome?next=${encodeURIComponent("//evil.example/")}`);
      await page.getByRole("button", { name: "Skip for now" }).click();
      await page.waitForURL((u) => u.pathname === "/");
      assert.equal(new URL(page.url()).origin, open.base);
      await ctx.close();
    });

    test("only the Owner can rename the organization, with a sensible name", async () => {
      const owner = await signIn(open, "org-owner@example.com");
      const org = orgOf(open, "org-owner@example.com");
      // No invitations in this version: put a second person in the organization as an Admin, by hand.
      const other = await signIn(open, "org-admin@example.com");
      const db = open.db();
      const adminId = (db.prepare("select id from user where email = ?").get("org-admin@example.com") as { id: string }).id;
      db.prepare("insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, 'admin', ?)").run(crypto.randomUUID(), org.id, adminId, Date.now());
      db.prepare("update session set active_organization_id = ? where user_id = ?").run(org.id, adminId);
      assert.equal((await call(open, "/api/organization/name", { body: { name: "Taken over" }, cookie: other })).status, 403);
      assert.equal((await call(open, "/api/organization/name", { body: { skip: true }, cookie: other })).status, 403);
      // Better Auth's own update route is switched off, for everyone.
      const lib = await call(open, "/api/auth/organization/update", { body: { organizationId: org.id, data: { name: "Taken over" } }, cookie: other });
      assert.equal(lib.status, 404);
      assert.deepEqual(orgOf(open, "org-owner@example.com"), org, "nothing changed");
      // The Owner: names are trimmed, 1 to 100 characters, no control characters or line breaks.
      for (const name of ["", "   ", "x".repeat(101), "a\u0000b", "two\nlines", "tab\there", "a\u2028b", "\u3164", "\u2800\u115f", "a\u200bb", "a\u200fb"]) {
        assert.equal((await call(open, "/api/organization/name", { body: { name }, cookie: owner })).status, 400, JSON.stringify(name));
      }
      assert.equal((await call(open, "/api/auth/organization/update", { body: { organizationId: org.id, data: { name: "bad\u0007" } }, cookie: owner })).status, 404);
      assert.equal(orgOf(open, "org-owner@example.com").name, org.name);
      const ok = await call(open, "/api/organization/name", { body: { name: " Ünïcode Team 🚀 " }, cookie: owner });
      assert.equal(ok.status, 200);
      assert.equal(orgOf(open, "org-owner@example.com").name, "Ünïcode Team 🚀");
      assert.equal((await call(open, "/api/organization/name", { body: { name: "x" }, cookie: null })).status, 401);
    });

    test("someone who is not the Owner of their active organization skips the welcome page", async () => {
      await signIn(open, "unnamed-owner@example.com");
      const org = orgOf(open, "unnamed-owner@example.com");
      assert.ok(!named(org));
      await signIn(open, "joiner@example.com");
      // Move them out of their own organization and into this one as a Member, by hand.
      const db = open.db();
      const own = orgOf(open, "joiner@example.com");
      const id = (db.prepare("select id from user where email = ?").get("joiner@example.com") as { id: string }).id;
      db.prepare("delete from member where organization_id = ?").run(own.id);
      db.prepare("delete from organization where id = ?").run(own.id);
      db.prepare("insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, 'member', ?)").run(crypto.randomUUID(), org.id, id, Date.now());
      const { next, cookie } = await signInTo(open, "joiner@example.com");
      assert.equal(next, "/");
      assert.equal(((await call(open, "/api/me", { cookie })).body.organization as { role: string }).role, "member");
    });

    test("the instance admin cannot take over someone's account", async () => {
      const victim = "takeover-victim@example.com";
      const victimCookie = await signIn(open, victim);
      assert.equal((await call(open, "/api/organization/name", { body: { name: "Victim Corp" }, cookie: victimCookie })).status, 200);
      const admin = await makeAdmin(open, "takeover-admin@example.com");
      const list = await call(open, "/api/auth/admin/list-users?searchValue=takeover-victim&searchField=email", { cookie: admin });
      assert.equal(list.status, 200, "the admin can still list people");
      const victimId = (list.body.users as { id: string }[])[0].id;
      // The takeover: give the victim's account an address the admin reads, then ask for a link to it.
      const mine = "takeover-admin+victim@example.com";
      for (const path of ["/api/auth/admin/update-user", "/api/auth//admin/update-user", "/api/auth/admin/update-user/"]) {
        const r = await call(open, path, { body: { userId: victimId, data: { email: mine } }, cookie: admin });
        assert.ok([403, 404].includes(r.status), `${path} answered ${r.status}`);
      }
      assert.equal(count(open, "select count(*) as n from user where id = ? and email = ?", victimId, victim), 1, "the victim keeps their address");
      const { cookie } = await signInTo(open, mine);
      const me = await call(open, "/api/me", { cookie });
      assert.equal((me.body.user as { email: string }).email, mine);
      assert.notEqual((me.body.organization as { name: string }).name, "Victim Corp", "a new account, not the victim's");
      // Every other admin route that acts as a person, changes who they are, or shows their session tokens is closed.
      const closedRoutes: [string, unknown][] = [
        ["/api/auth/admin/update-user", { userId: victimId, data: { name: "Renamed by admin" } }],
        ["/api/auth/admin/update-user", { userId: victimId, data: { emailVerified: false } }],
        ["/api/auth/admin/set-role", { userId: victimId, role: "admin" }],
        ["/api/auth/admin/create-user", { email: "made-by-admin@example.com", name: "x", data: { emailVerified: true } }],
        ["/api/auth/admin/set-user-password", { userId: victimId, newPassword: "a-long-password-0123" }],
        ["/api/auth/admin/list-user-sessions", { userId: victimId }],
        [`/api/auth/admin/get-user?id=${victimId}`, undefined],
        ["/api/auth/admin/impersonate-user", { userId: victimId }],
      ];
      for (const [path, body] of closedRoutes) {
        const r = await call(open, path, { body, cookie: admin });
        assert.ok([403, 404].includes(r.status), `${path} ${JSON.stringify(body)} answered ${r.status}`);
      }
      assert.equal(userCount(open, "made-by-admin@example.com"), 0);
      assert.equal(count(open, "select count(*) as n from user where id = ? and role = 'user' and name = '' and email_verified = 1", victimId), 1, "nothing about the victim changed");
      assert.equal((await call(open, "/api/me", { cookie: victimCookie })).status, 200);
      // What the admin keeps: ban, unban.
      assert.equal((await call(open, "/api/auth/admin/ban-user", { body: { userId: victimId }, cookie: admin })).status, 200);
      assert.equal((await call(open, "/api/me", { cookie: victimCookie })).status, 401, "a ban ends their sessions");
      assert.equal((await call(open, "/api/auth/admin/unban-user", { body: { userId: victimId }, cookie: admin })).status, 200);
    });

    test("when the instance admin removes someone, the organization only they were in goes too", async () => {
      await signIn(open, "removed@example.com");
      const org = orgOf(open, "removed@example.com");
      const admin = await makeAdmin(open, "remover@example.com");
      const r = await call(open, "/api/auth/admin/remove-user", { body: { userId: idOf(open, "removed@example.com") }, cookie: admin });
      assert.equal(r.status, 200);
      assert.equal(userCount(open, "removed@example.com"), 0);
      assert.equal(count(open, "select count(*) as n from organization where id = ?", org.id), 0);
    });

    test("delete my data also removes invitations and waiting links for the address, in any letter case", async () => {
      const email = "mixed-case@example.com";
      const cookie = await signIn(open, email);
      await signIn(open, "inviter@example.com");
      const inviterOrg = orgOf(open, "inviter@example.com");
      const db = open.db();
      // Invitations have no route in this version; put one in by hand, as an older install might hold.
      db.prepare("insert into invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id) values (?, ?, ?, 'member', 'pending', ?, ?, ?)").run(
        crypto.randomUUID(),
        inviterOrg.id,
        "Mixed-Case@Example.COM",
        Date.now() + 3_600_000,
        Date.now(),
        idOf(open, "inviter@example.com"),
      );
      db.prepare("insert into verification (id, identifier, value, expires_at) values (?, ?, ?, ?)").run(
        crypto.randomUUID(),
        `magic-link:by-hand-${crypto.randomUUID()}`,
        JSON.stringify({ type: "magic-link", email: "MIXED-CASE@example.com" }),
        Date.now() + 300_000,
      );
      assert.equal((await call(open, "/api/account/delete", { body: {}, cookie })).status, 200);
      assert.equal(count(open, "select count(*) as n from invitation where lower(email) = ?", email), 0);
      assert.equal(count(open, "select count(*) as n from verification where lower(value) like ?", `%${email}%`), 0);
    });

    test("organization routes with no page answer 404", async () => {
      const cookie = await signIn(open, "org-routes@example.com");
      const org = orgOf(open, "org-routes@example.com");
      const routes: [string, unknown][] = [
        ["/api/auth/organization/invite-member", { email: "invited@example.com", role: "member" }],
        ["/api/auth/organization/invite-member/", { email: "invited@example.com", role: "member" }],
        ["/api/auth//organization/invite-member", { email: "invited@example.com", role: "member" }],
        ["/api/auth/organization/accept-invitation", { invitationId: "x" }],
        ["/api/auth/organization/reject-invitation", { invitationId: "x" }],
        ["/api/auth/organization/cancel-invitation", { invitationId: "x" }],
        ["/api/auth/organization/get-invitation?id=x", undefined],
        ["/api/auth/organization/list-invitations", undefined],
        ["/api/auth/organization/list-user-invitations", undefined],
        ["/api/auth/organization/create", { name: "Another", slug: "another" }],
        ["/api/auth/organization/update", { organizationId: org.id, data: { name: "x" } }],
        ["/api/auth/organization/delete", { organizationId: org.id }],
        ["/api/auth/organization/set-active", { organizationId: org.id }],
        ["/api/auth/organization/leave", { organizationId: org.id }],
        ["/api/auth/organization/update-member-role", { memberId: "x", role: "admin" }],
        ["/api/auth/organization/remove-member", { memberIdOrEmail: "x" }],
        ["/api/auth/organization/list", undefined],
        ["/api/auth/organization/list-members", undefined],
        ["/api/auth/organization/get-full-organization", undefined],
      ];
      for (const [path, body] of routes) assert.equal((await call(open, path, { body, cookie })).status, 404, path);
      assert.equal(count(open, "select count(*) as n from invitation where email = 'invited@example.com'"), 0);
      assert.equal(orgOf(open, "org-routes@example.com").name, org.name);
    });

    test("IPv6 addresses in one /64 share one per-IP limit", async () => {
      const codes = [];
      for (let i = 0; i < 21; i++) codes.push((await call(open, MAGIC, { body: { email: `v6-${i}@example.com` }, ip: `2001:db8:64:1:${(i + 1).toString(16)}::${i + 7}` })).status);
      assert.deepEqual(codes, [...Array(20).fill(200), 429]);
    });

    test("whoever asks for a link cannot name the new account, and names are cleaned", async () => {
      const email = "named-by-stranger@example.com";
      const r = await call(open, MAGIC, { body: { email, name: "Your account is suspended\ncall +1 555 0100 now\u202e" + "x".repeat(300) }, ip: freshIp() });
      assert.equal(r.status, 200);
      const used = await call(open, "/api/sign-in/link", { body: { token: await mailFor(open, email) }, ip: freshIp() });
      const me = await call(open, "/api/me", { cookie: used.cookie });
      assert.equal((me.body.user as { name: string }).name, "");
      assert.equal((me.body.organization as { name: string }).name, "named-by-stranger");
      // The person's own name, from the account page: trimmed, one line, no direction overrides, 100 characters at most.
      const upd = await call(open, "/api/auth/update-user", { body: { name: " Pat\u202e \nExample\u0007\u2066 " + "y".repeat(500) }, cookie: used.cookie });
      assert.equal(upd.status, 200);
      const name = ((await call(open, "/api/me", { cookie: used.cookie })).body.user as { name: string }).name;
      assert.ok(name.startsWith("Pat Example y"), JSON.stringify(name));
      assert.ok([...name].length <= 100, `${[...name].length} characters`);
      assert.doesNotMatch(name, /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
      // Direction marks and other characters that show nothing are taken out; a name that looks blank is empty.
      const cases: [string, string][] = [
        ["x\u200e\u200f\u061cy", "xy"],
        ["a\u00adb\ufeffc\u180ed\u200be", "abcde"],
        ["A\u{E0041}\u{E0042}tag", "Atag"],
        ["\u3164\u115f", ""],
        [" \u2800 \uffa0 ", ""],
        ["\ud800lone", "lone"],
      ];
      for (const [typed, stored] of cases) {
        assert.equal((await call(open, "/api/auth/update-user", { body: { name: typed }, cookie: used.cookie })).status, 200);
        assert.equal(((await call(open, "/api/me", { cookie: used.cookie })).body.user as { name: string }).name, stored, JSON.stringify(typed));
      }
    });

    test("an update that only sends a picture keeps the name, and no picture is kept", async () => {
      const email = "picture-only@example.com";
      const cookie = await signIn(open, email);
      assert.equal((await call(open, "/api/auth/update-user", { body: { name: "Pat" }, cookie })).status, 200);
      assert.equal((await call(open, "/api/auth/update-user", { body: { image: "https://evil.example/x.png" }, cookie })).status, 200);
      assert.deepEqual(open.db().prepare("select name, image from user where email = ?").get(email), { name: "Pat", image: null });
    });

    test("no sign-in with an ID token from the browser, so the server never fetches Google's signing keys", async () => {
      const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const token = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({ iss: "https://accounts.google.com", aud: "test-google", sub: "1", email: "id-token@example.com" })}.c2ln`;
      for (const provider of ["google", "github"]) {
        const r = await call(open, "/api/auth/sign-in/social", { body: { provider, idToken: { token } }, ip: freshIp() });
        assert.equal(r.status, 404, `${provider}: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.code, "ID_TOKEN_NOT_SUPPORTED");
      }
      assert.deepEqual(await (await fetch(`${stubUrl}/control`)).json(), { certsAsked: 0 });
      assert.equal(userCount(open, "id-token@example.com"), 0);
    });

    test("a request body over 64 KiB is refused before it is read", async () => {
      const big = JSON.stringify({ email: "big-body@example.com", pad: "x".repeat(1024 * 1024) });
      // Each on a connection of its own: the server answers before the body is all sent and drops what it does not
      // read, so the connection is no use after. Kept alive, as a browser's is: asked to close (agent: false sends
      // Connection: close), Node closes the socket the moment the 413 is written, with the body still arriving, and
      // the reset that follows can reach the client before the 413 does (EPIPE in about 1 send in 30 here).
      // ponytail: the Node server does no lingering close, so such a client can see a reset in place of the 413.
      const send = (path: string, chunked: boolean) =>
        new Promise<{ status: number; body: string }>((resolve, reject) => {
          const headers: Record<string, string> = { origin: open.base, "content-type": "application/json", "x-test-ip": freshIp() };
          if (!chunked) headers["content-length"] = String(Buffer.byteLength(big));
          const agent = new HttpAgent({ keepAlive: true, maxSockets: 1 });
          const req = httpRequest(`${open.base}${path}`, { method: "POST", agent, headers }, (res) => {
            let text = "";
            res.on("data", (d) => (text += d));
            res.on("end", () => {
              resolve({ status: res.statusCode ?? 0, body: text });
              req.destroy();
              agent.destroy();
            });
          });
          req.on("error", reject);
          for (let i = 0; i < big.length; i += 16 * 1024) req.write(big.slice(i, i + 16 * 1024));
          req.end();
        });
      // The same reset can reach the client first on the Worker too (`wrangler dev` sits in between), so a dropped
      // connection is tried again. A 413 must still arrive: any other answer, or five drops in a row, fails.
      const refused = async (path: string, chunked: boolean) => {
        for (let tries = 1; ; tries++)
          try {
            return await send(path, chunked);
          } catch (e) {
            if (tries === 5 || !["ECONNRESET", "EPIPE"].includes((e as { code?: string }).code ?? "")) throw e;
          }
      };
      // With a Content-Length, and sent in chunks without one (read only up to the limit).
      for (const chunked of [false, true]) assert.deepEqual(await refused(MAGIC, chunked), { status: 413, body: JSON.stringify({ error: "too_large" }) }, `chunked: ${chunked}`);
      // Better Auth's own routes sit behind the same limit.
      assert.equal((await refused("/api/auth/sign-out", false)).status, 413);
      // Under the limit is read as before.
      assert.equal((await call(open, MAGIC, { body: { email: "small-body@example.com", pad: "x".repeat(60 * 1024) }, ip: freshIp() })).status, 200);
      await mailFor(open, "small-body@example.com");
      assert.equal(mailCount(open, "big-body@example.com"), 0);
    });

    test("a body that is not JSON gets 400 and no error line in the log", async () => {
      const from = open.log().length;
      const cookie = await signIn(open, "malformed@example.com");
      for (const path of ["/api/sign-in/link", "/api/sign-in/link/address", "/api/organization/name", "/api/setup", "/api/account/delete", MAGIC]) {
        const r = await call(open, path, { body: '{"token": "abc', cookie, ip: freshIp() });
        assert.equal(r.status, 400, `${path}: ${JSON.stringify(r.body)}`);
      }
      await sleep(300);
      assert.doesNotMatch(logSince(open, from), /request_failed/);
    });

    test("looking up whose link it is does not use up the presses of Continue", async () => {
      const ip = freshIp();
      for (let i = 0; i < 30; i++) assert.equal((await call(open, "/api/sign-in/link/address", { body: { token: `wrong-${i}` }, ip })).status, 400);
      const email = "busy-office@example.com";
      await call(open, MAGIC, { body: { email }, ip });
      const token = await mailFor(open, email);
      assert.equal((await call(open, "/api/sign-in/link/address", { body: { token }, ip })).status, 429, "the 31st lookup from this IP");
      assert.equal((await call(open, "/api/sign-in/link", { body: { token }, ip })).status, 200, "Continue still works");
    });

    test("the link page can say whose link it is, without using it up", async () => {
      const ip = freshIp();
      const email = "whose@example.com";
      await call(open, MAGIC, { body: { email }, ip });
      const token = await mailFor(open, email);
      const look = await call(open, "/api/sign-in/link/address", { body: { token }, ip });
      assert.equal(look.status, 200);
      assert.deepEqual(look.body, { email });
      for (const bad of ["x".repeat(32), `${token}x`, token.slice(1)]) {
        const r = await call(open, "/api/sign-in/link/address", { body: { token: bad }, ip });
        assert.equal(r.status, 400, bad);
        assert.ok(!JSON.stringify(r.body).includes("@"), "a wrong token learns nothing");
      }
      assert.equal((await call(open, "/api/sign-in/link", { body: { token }, ip })).status, 200, "the link still works after the look");
      assert.equal((await call(open, "/api/sign-in/link/address", { body: { token }, ip })).status, 400, "a used link says nothing");
    });

    test("a failing database query logs no email address or token", async () => {
      const email = "log-leak@example.com";
      const cookie = await signIn(open, email);
      const sessionToken = decodeURIComponent(cookie.split("=")[1]).split(".")[0];
      // A link waiting for the address, so "delete my data" has a row to remove where the trigger below fails.
      await call(open, MAGIC, { body: { email }, ip: freshIp() });
      const token = await mailFor(open, email, 1);
      const db = open.db();
      db.exec("create trigger fail_delete before delete on verification begin select raise(abort, 'forced failure'); end");
      let from = open.log().length;
      try {
        const r = await call(open, "/api/account/delete", { body: {}, cookie });
        assert.equal(r.status, 500);
        assert.deepEqual(Object.keys(r.body).sort(), ["error", "requestId"]);
      } finally {
        db.exec("drop trigger fail_delete");
      }
      await sleep(500);
      let written = logSince(open, from);
      assert.match(written, /"event":"request_failed"/);
      for (const secret of [email, token, sessionToken]) assert.ok(!written.includes(secret), `the log has ${secret}:\n${written}`);
      // A failure inside Better Auth: a sign-in link it cannot store. The answer is the route's own all the same (it
      // goes before Better Auth is asked), and the failure is logged after it.
      const other = "log-leak-2@example.com";
      db.exec("create trigger fail_insert before insert on verification begin select raise(abort, 'forced failure'); end");
      from = open.log().length;
      try {
        const r = await call(open, MAGIC, { body: { email: other }, ip: freshIp() });
        assert.equal(r.status, 200);
        assert.deepEqual(r.body, { status: true });
        assert.ok(await until(() => logSince(open, from).includes('"event":"sign_in_email_failed"')), "the failure was logged");
      } finally {
        db.exec("drop trigger fail_insert");
      }
      written = logSince(open, from);
      assert.ok(!written.includes(other), `the log has the address:\n${written}`);
    });

    test("the API describes itself", async () => {
      const r = await call(open, "/api/openapi.json");
      assert.equal(r.status, 200);
      const paths = Object.keys(r.body.paths as object);
      for (const p of ["/api/sign-in/link", "/api/sign-in/next", "/api/organization/name", "/api/me", "/api/account/delete", "/api/auth/sign-in/magic-link"]) assert.ok(paths.includes(p), p);
    });
  });

  describe("with Turnstile on", () => {
    // First on this server: nothing has counted toward a limit there yet, so the next request that does sweeps.
    test("expired sign-in links, states and sessions are deleted", async () => {
      const db = guarded.db();
      const past = Date.now() - 60_000;
      const later = Date.now() + 3_600_000;
      const userId = crypto.randomUUID();
      db.prepare("insert into user (id, name, email, email_verified) values (?, '', ?, 1)").run(userId, "sweep@example.com");
      const link = db.prepare("insert into verification (id, identifier, value, expires_at) values (?, ?, '{}', ?)");
      link.run(crypto.randomUUID(), "sweep-expired", past);
      link.run(crypto.randomUUID(), "sweep-live", later);
      const session = db.prepare("insert into session (id, token, user_id, expires_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?)");
      session.run(crypto.randomUUID(), "sweep-expired", userId, past, past, past);
      session.run(crypto.randomUUID(), "sweep-live", userId, later, Date.now(), Date.now());
      // Any request that counts toward a limit: here, asking whose a (wrong) link is.
      assert.equal((await call(guarded, "/api/sign-in/link/address", { body: { token: "wrong" }, ip: freshIp() })).status, 400);
      assert.deepEqual(db.prepare("select identifier from verification where identifier like 'sweep-%'").all(), [{ identifier: "sweep-live" }]);
      assert.deepEqual(db.prepare("select token from session where token like 'sweep-%'").all(), [{ token: "sweep-live" }]);
    });

    test("a malformed address or a failed Turnstile check counts against the IP, and Cloudflare is not called past the limit", async () => {
      const ip = freshIp();
      const asked = await turnstileAsked();
      const codes = [];
      for (let i = 0; i < 10; i++) codes.push((await call(guarded, MAGIC, { body: { email: `not-an-address-${i}` }, ip })).status);
      for (let i = 0; i < 10; i++) codes.push((await call(guarded, MAGIC, { body: { email: `robot${i}@example.com` }, ip, captcha: "junk" })).status);
      for (let i = 0; i < 5; i++) codes.push((await call(guarded, MAGIC, { body: { email: `robot-late${i}@example.com` }, ip, captcha: "junk" })).status);
      assert.deepEqual(codes, [...Array(10).fill(400), ...Array(10).fill(403), ...Array(5).fill(429)]);
      assert.equal((await turnstileAsked()) - asked, 10, "Cloudflare asked once per check below the limit, and not after");
      // A passing answer from another IP still gets its email.
      assert.equal((await call(guarded, MAGIC, { body: { email: "human@example.com" }, ip: freshIp(), captcha: "pass" })).status, 200);
      await mailFor(guarded, "human@example.com");
    });

    test("a fresh link for delete my data needs no Turnstile answer", async () => {
      const email = "fresh-link@example.com";
      const ctx = await newContext(guarded);
      // Cloudflare's widget, stood in for by one that answers "pass" at once.
      await ctx.route("https://challenges.cloudflare.com/**", (route) =>
        route.fulfill({ contentType: "text/javascript", body: `window.turnstile={render(el,o){setTimeout(()=>o.callback("pass"));return "w"},reset(){}}` }),
      );
      const page = await ctx.newPage();
      await browserSignIn(guarded, page, email);
      // The sign-in is now older than 5 minutes.
      guarded.db().prepare("update session set created_at = ? where user_id = (select id from user where email = ?)").run(Date.now() - 6 * 60_000, email);
      await page.getByRole("button", { name: "Delete my data" }).click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page.getByText("For this step, sign in again").waitFor();
      const asked = await turnstileAsked();
      const before = mailCount(guarded, email);
      await page.getByRole("button", { name: "Email me a link" }).click();
      await page.getByText("A new link is on its way").waitFor();
      await mailFor(guarded, email, before);
      assert.equal(await turnstileAsked(), asked, "no Turnstile check for a signed-in person's own address");
      // Signed out, the route sends nothing.
      assert.equal((await call(guarded, "/api/account/fresh-link", { body: {}, ip: freshIp() })).status, 401);
      await ctx.close();
    });
  });

  describe("closed sign-up and the first admin", () => {
    test("the setup code makes the first instance admin, once", async () => {
      // A Worker has no start step: it sets up on its first request, and prints the code then.
      await call(closed, "/api/sign-in/options");
      await new Promise((r) => setTimeout(r, 300));
      const line = events(closed).find((e) => e.event === "setup_code");
      assert.equal(line?.message, "setup_code", "the row in a log list says what it is, without the code");
      const code = String(line?.code);
      assert.match(code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      assert.equal((await call(closed, "/api/setup", { body: { code: "AAAA-BBBB-CCCC", email: "admin@example.com" }, ip: freshIp() })).status, 403);
      // An address that already has an account would get a link and no admin role: refused, and nothing is sent.
      closed.db().prepare("insert into user (id, name, email, email_verified) values (?, '', ?, 1)").run(crypto.randomUUID(), "had-account@example.com");
      const taken = await call(closed, "/api/setup", { body: { code, email: "Had-Account@example.com" }, ip: freshIp() });
      assert.deepEqual([taken.status, taken.body.error], [409, "account_exists"]);
      assert.equal((await call(closed, "/api/setup", { body: { code, email: "admin@example.com" }, ip: freshIp() })).status, 200);
      const token = await mailFor(closed, "admin@example.com");
      const used = await call(closed, "/api/sign-in/link", { body: { token }, ip: freshIp() });
      assert.equal(used.status, 200);
      const me = await call(closed, "/api/me", { cookie: used.cookie });
      assert.equal((me.body.user as { instanceAdmin: boolean }).instanceAdmin, true);
      assert.equal((me.body.organization as { role: string }).role, "owner");
      assert.equal((await call(closed, "/api/setup", { body: { code, email: "second@example.com" }, ip: freshIp() })).status, 409);
      assert.equal((closed.db().prepare("select count(*) as n from verification where identifier like 'instance-setup%'").get() as { n: number }).n, 0, "setup codes are gone");
      // The instance admin cannot act as anyone else.
      const imp = await call(closed, "/api/auth/admin/impersonate-user", { body: { userId: "x" }, cookie: used.cookie });
      assert.equal(imp.status, 404);
    });

    test("an unknown address gets the same answer as a known one, and no email", async () => {
      const known = await call(closed, MAGIC, { body: { email: "admin@example.com" }, ip: freshIp() });
      const unknown = await call(closed, MAGIC, { body: { email: "stranger@example.com" }, ip: freshIp() });
      assert.equal(known.status, 200);
      assert.deepEqual(seen(unknown), seen(known));
      await mailFor(closed, "admin@example.com", 1);
      await sleep(600);
      assert.equal(mailCount(closed, "stranger@example.com"), 0);
      assert.equal(userCount(closed, "stranger@example.com"), 0);
    });

    test("a body type that only starts with application/json is refused, the same with an account or without", async () => {
      closed.db().prepare("insert into user (id, name, email, email_verified) values (?, '', ?, 1)").run(crypto.randomUUID(), "typed@example.com");
      const ask = (email: string) => call(closed, MAGIC, { body: { email }, ip: freshIp(), type: "application/jsonx" });
      const known = await ask("typed@example.com");
      const unknown = await ask("untyped@example.com");
      assert.equal(known.status, 403);
      assert.deepEqual(seen(unknown), seen(known));
      await sleep(600);
      assert.equal(mailCount(closed, "typed@example.com"), 0);
    });

    test("strangers cannot spend the daily email budget, and people with an account still get links once it is spent", async () => {
      // Addresses with no account: no email, so nothing is taken from the budget (6 a day on this server).
      const ended = askEnds(closed);
      for (let i = 0; i < 10; i++) assert.equal((await call(closed, MAGIC, { body: { email: `budget-stranger${i}@example.com` }, ip: freshIp() })).status, 200, `stranger ${i}`);
      await until(() => askEnds(closed) >= ended + 10);
      assert.ok(!events(closed).some((e) => e.event === "email_budget_reached"), "ten strangers spent nothing");
      // People with accounts, put in by hand: each email counts, the budget runs out, and they all still get their link.
      const people = Array.from({ length: 8 }, (_, i) => `budget-member${i}@example.com`);
      const insert = closed.db().prepare("insert into user (id, name, email, email_verified) values (?, '', ?, 1)");
      for (const email of people) insert.run(crypto.randomUUID(), email);
      const answers = [];
      for (const email of people) answers.push(await call(closed, MAGIC, { body: { email }, ip: freshIp() }));
      assert.deepEqual(answers.map((a) => a.status), Array(8).fill(200));
      for (const email of people) await mailFor(closed, email);
      assert.ok(events(closed).some((e) => e.event === "email_budget_reached"));
      // Spent or not, an unknown address gets the same answer.
      const unknown = await call(closed, MAGIC, { body: { email: "budget-late-stranger@example.com" }, ip: freshIp() });
      assert.deepEqual(seen(unknown), seen(answers.at(-1)!));
    });
  });
});
