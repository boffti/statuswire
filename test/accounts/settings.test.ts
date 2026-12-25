// The account settings screens and the invitation page, pressed in a real browser on one runtime (RUNTIME=node or
// worker), and checked in the database. What the server allows is in organizations.test.ts; this is that the pages ask
// for it, show it, and offer nobody a control they may not use. Needs MODE=accounts SIGNUP=closed pnpm build:static
// first, and Chrome. SCREENSHOTS=<folder> also photographs every screen.
import assert from "node:assert/strict";
import type { Server as HttpServer } from "node:http";
import { after, before, describe, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { codeSignIn, type ContextOptions, makeContext, typeCode } from "./browser.ts";
import { codeFor, mailCount, mailFor, portOffset, type Runtime, SECRET, type Server, signIn, start, until } from "./harness.ts";
import { startStub } from "./stub-oauth.ts";

const runtime = (process.env.RUNTIME ?? "node") as Runtime;
const portBase = (runtime === "node" ? 3740 : 3750) + portOffset;
const STUB = (runtime === "node" ? 3760 : 3761) + portOffset;
const shots = process.env.SCREENSHOTS;

let stub: HttpServer;
let s: Server; // sign-up closed, as on the hosted wall
let browser: Browser;

before(async () => {
  stub = await startStub(STUB);
  s = await start(runtime, "settings", portBase, {
    MODE: "accounts", SIGNUP: "closed", BETTER_AUTH_SECRET: SECRET, MAIL: "console", STUB_URL: `http://localhost:${STUB}`, EMAIL_DAILY_BUDGET: "5000",
    GOOGLE_CLIENT_ID: "test-google", GOOGLE_CLIENT_SECRET: "test-google-secret", GITHUB_CLIENT_ID: "test-github", GITHUB_CLIENT_SECRET: "test-github-secret",
  });
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => {
  await browser?.close();
  await s?.stop();
  stub?.close();
});

const DAY = 86_400_000;
const run = (q: string, ...a: unknown[]) => s.db().prepare(q).run(...a);
const one = <T>(q: string, ...a: unknown[]) => s.db().prepare(q).get(...a) as T;
const idOf = (email: string) => one<{ id: string }>("select id from user where email = ?", email).id;
const orgId = (name: string) => one<{ id: string } | undefined>("select id from organization where name = ?", name)?.id;
const roleIn = (org: string, email: string) => one<{ role: string } | undefined>("select m.role from member m join user u on u.id = m.user_id where m.organization_id = ? and u.email = ?", org, email)?.role;
const makeOld = (email: string) => run("update session set created_at = created_at - ? where user_id = ?", 6 * 60_000, idOf(email));

// Someone who already has an account and a named personal organization, put straight in the database.
function person(name: string, email: string, organization: string, ago = 40 * DAY) {
  const id = crypto.randomUUID();
  const at = Date.now() - ago;
  run("insert into user (id, name, email, email_verified, created_at, updated_at) values (?, ?, ?, 1, ?, ?)", id, name, email, at, at);
  join(makeOrg(organization, at), email, "owner", at);
  return email;
}
function makeOrg(name: string, at = Date.now()) {
  const id = crypto.randomUUID();
  run("insert into organization (id, name, slug, created_at, metadata) values (?, ?, ?, ?, ?)", id, name, crypto.randomUUID(), at, JSON.stringify({ named: true }));
  return id;
}
function join(org: string, email: string, role: string, at = Date.now()) {
  run("insert into member (id, organization_id, user_id, role, created_at) values (?, ?, ?, ?, ?)", crypto.randomUUID(), org, idOf(email), role, at);
}

const visitor = (opts?: ContextOptions) => makeContext(browser, `http://localhost:${STUB}`, s, opts);
// A browser already signed in as this person, looking at `path`.
async function signedIn(email: string, path: string, opts?: ContextOptions, cookie?: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await visitor(opts);
  const set = cookie ?? (await signIn(s, email));
  const [name, value] = [set.slice(0, set.indexOf("=")), set.slice(set.indexOf("=") + 1)];
  await ctx.addCookies([{ name, value, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  await ctx.addInitScript(() => localStorage.setItem("statuswire:used-sign-in", "1"));
  const page = await ctx.newPage();
  await page.goto(s.base + path);
  return { ctx, page };
}
// Signed in, with this organization open.
async function openedIn(email: string, org: string) {
  const cookie = await signIn(s, email);
  run("update session set active_organization_id = ? where id = (select id from session where user_id = ? order by created_at desc limit 1)", org, idOf(email));
  return cookie;
}
const inviteLink = async (email: string, had: number) => `${s.base}/invitation#token=${await mailFor(s, email, had)}`;
// By slot: a toast has the role of a dialog too.
const dialog = (page: Page) => page.locator("[data-slot=dialog-popup], [data-slot=alert-dialog-popup]");
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const row = (page: Page, text: string) => page.locator("[data-slot=sidebar-inset] li").filter({ hasText: text });
async function pick(page: Page, box: ReturnType<Page["locator"]>, option: string | RegExp) {
  await box.click();
  await page.getByRole("option", { name: option }).click();
}
// An open dialog hides the page behind it from roles, so first wait for the dialog to close.
async function gone(page: Page, name: string | RegExp) {
  await dialog(page).waitFor({ state: "detached" });
  await button(page, name).waitFor({ state: "detached" });
}
const see = (page: Page, text: string | RegExp) => page.getByText(text).first().waitFor();
const switcher = (page: Page, name: string) => button(page, `Organization: ${name}. Switch organization`);

describe(`account settings on ${runtime}`, () => {
  test("signed in, the sidebar has the wall and the list of walls, as it does signed out", async () => {
    const { ctx, page } = await signedIn(person("Wren Hale", "wren.walls@example.com", "Wren's own"), "/catalog");
    await switcher(page, "Wren's own").waitFor();
    const nav = page.getByRole("navigation", { name: "Main" });
    const links = nav.locator("[data-slot=sidebar-content] a");
    assert.deepEqual((await links.allInnerTexts()).map((t) => t.trim()), ["Wall", "Walls", "Catalog", "Activity", "Alerts", "Feed health", "Map"]);
    await nav.getByRole("link", { name: "Walls", exact: true }).click();
    await page.waitForURL(`${s.base}/walls`);
    assert.equal(await nav.getByRole("link", { name: "Walls", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await nav.getByRole("link", { name: "Wall", exact: true }).getAttribute("href"), "/");
    // One wall is marked active: the only one, then the new one (which opens), then whichever is opened.
    const active = page.locator("[data-slot=card][aria-current=true]");
    await active.getByText("My wall").waitFor();
    await button(page, "New wall").click();
    await dialog(page).getByLabel("Name").fill("Night shift");
    await button(page, "Create and open").click();
    await page.waitForURL(`${s.base}/`);
    const marked = async (name: string) => {
      await page.goto(`${s.base}/walls`);
      await active.getByText(name).waitFor();
      await active.getByText("Active").waitFor();
      assert.equal(await active.count(), 1);
    };
    await marked("Night shift");
    await button(page, "Open My wall").first().click();
    await page.waitForURL(`${s.base}/`);
    await marked("My wall");
    if (shots) {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: `${shots}/walls-active-dark-1280.png` });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${shots}/walls-active-dark-390.png` });
    }
    await ctx.close();
  });

  test("the catalog adds to the only wall in one press, and with several walls to the ones picked", async () => {
    const ctx = await visitor({ dark: true });
    const page = await ctx.newPage();
    const walls = () => page.evaluate(() => JSON.parse(localStorage.getItem("statuswire:walls")!) as { current: string; walls: { id: string; name: string; ids: string[]; custom: { url: string }[] }[] });
    const on = async (name: string) => (await walls()).walls.find((w) => w.name === name)!.ids;
    await page.goto(`${s.base}/`);
    await page.locator("header").getByRole("link", { name: "Sign in" }).waitFor(); // the header's buttons are there
    assert.equal(await page.locator("header").getByRole("link", { name: "Add services" }).count(), 0, "no + button on the wall");

    // One wall: no menu.
    await page.goto(`${s.base}/catalog`);
    await page.getByLabel("Search vendors").fill("netlify");
    await button(page, "Add Netlify to your wall").click();
    await button(page, "Netlify is on your wall. Remove it").waitFor();
    assert.ok((await on("My wall")).includes("netlify"));

    // A second wall, which becomes the active one; the catalog can still change the first.
    await page.goto(`${s.base}/walls`);
    await button(page, "New wall").click();
    await dialog(page).getByLabel("Name").fill("Night shift");
    await button(page, "Create and open").click();
    await page.waitForURL(`${s.base}/`);
    const before = (await walls()).current;
    await page.goto(`${s.base}/catalog`);
    await page.getByLabel("Search vendors").fill("linear");
    await button(page, "Add Linear to a wall").click();
    const pickWall = (name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });
    await pickWall("My wall").click();
    await button(page, "Linear is on My wall. Choose walls").waitFor({ state: "attached" });
    assert.ok((await on("My wall")).includes("linear"));
    assert.deepEqual(await on("Night shift"), []);
    assert.equal((await walls()).current, before, "the active wall stays active");
    // The list is still open: a second wall, then off the first.
    await pickWall("Night shift").click();
    if (shots) await page.screenshot({ path: `${shots}/catalog-pick-wall-dark-1280.png` });
    await pickWall("My wall").click();
    await page.keyboard.press("Escape");
    await button(page, "Linear is on Night shift. Choose walls").waitFor();
    assert.deepEqual(await on("Night shift"), ["linear"]);
    assert.ok(!(await on("My wall")).includes("linear"));

    // Only one wall's services.
    await page.getByLabel("Search vendors").fill("");
    await pick(page, page.getByLabel("Category"), /On Night shift/);
    await page.getByText("Showing 1 of 1").waitFor();
    await page.getByRole("heading", { name: "Linear", exact: true }).waitFor();
    await pick(page, page.getByLabel("Category"), "All categories");

    // A pasted feed goes on the wall picked, not the active one.
    const feed = "https://statuswire.example/history.atom";
    await page.route(feed, (r) => r.fulfill({ contentType: "application/atom+xml", headers: { "access-control-allow-origin": "*" }, body: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Example Status</title></feed>` }));
    const custom = async (name: string) => (await walls()).walls.find((w) => w.name === name)!.custom.map((c) => c.url);
    await button(page, "Paste a custom feed").click();
    await dialog(page).getByLabel("Feed URL").fill(feed);
    await dialog(page).getByLabel("Name (optional)").fill("Our own");
    await pick(page, dialog(page).getByLabel("Wall"), "My wall");
    await button(page, "Check and add").click();
    await dialog(page).filter({ hasText: "Paste a custom feed" }).waitFor({ state: "detached" });
    assert.deepEqual([await custom("My wall"), await custom("Night shift")], [[feed], []]);

    // Moved to the other wall by unticking first: its card and list stay while the list is open, so it is not lost.
    await page.getByLabel("Search vendors").fill("our own");
    await button(page, "Our own is on My wall. Choose walls").click();
    await pickWall("My wall").click();
    assert.deepEqual([await custom("My wall"), await custom("Night shift")], [[], []]);
    await pickWall("Night shift").click();
    assert.deepEqual([await custom("My wall"), await custom("Night shift")], [[], [feed]]);
    // Taken off everywhere and the list closed: the card is gone, and Undo brings it back.
    await pickWall("Night shift").click();
    await page.keyboard.press("Escape");
    await page.getByText("No vendor matches").waitFor();
    assert.ok((await page.getByLabel("Feed URL").boundingBox())!.width > 200, "room to paste an address");
    if (shots) await page.screenshot({ path: `${shots}/catalog-undo-dark-1280.png` });
    await button(page, "Undo").first().click();
    await button(page, /^Our own is on/).waitFor();
    assert.equal([...(await custom("My wall")), ...(await custom("Night shift"))].length, 1);

    if (shots) {
      await page.goto(`${s.base}/catalog`);
      await button(page, /^Linear is on|^Add .* to a wall/).first().waitFor();
      await page.screenshot({ path: `${shots}/catalog-dark-1280.png` });
      await button(page, "Paste a custom feed").click();
      await dialog(page).getByLabel("Wall").waitFor();
      await page.waitForTimeout(400); // the dialog fades in
      await page.screenshot({ path: `${shots}/catalog-paste-dark-1280.png` });
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 390, height: 844 });
      await button(page, /^Add .* to a wall/).first().click();
      await pickWall("My wall").waitFor();
      await page.screenshot({ path: `${shots}/catalog-pick-wall-dark-390.png` });
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.goto(`${s.base}/`);
      await page.getByText("This wall has no services yet").or(page.getByText("Linear")).first().waitFor();
      await page.screenshot({ path: `${shots}/wall-no-plus-dark-1280.png` });
    }
    await ctx.close();
  });

  test("make an organization, invite, sign in from the invitation, join, switch, change a role, hand over, remove, leave, delete", async () => {
    const maya = person("Maya Chen", "maya.story@example.com", "Maya's own");
    const sam = person("Sam Rivera", "sam.story@example.com", "Sam's own");
    const kim = "kim.story@example.com"; // no account: sign-up is closed, and the invitation is what lets them in
    const a = await signedIn(maya, "/settings/organizations");

    // Make one: it opens, and shows who is in it.
    await button(a.page, "New organization").click();
    await dialog(a.page).getByLabel("Organization name").fill("Northwind Story");
    await button(a.page, "Create and open").click();
    await a.page.waitForURL(`${s.base}/settings/members`);
    await see(a.page, "People who belong to Northwind Story");
    await switcher(a.page, "Northwind Story").waitFor();
    const org = orgId("Northwind Story")!;
    join(org, sam, "member");

    // Invite. The same address twice is refused, in words.
    const had = mailCount(s, kim);
    for (const again of [false, true]) {
      await button(a.page, "Invite people").click();
      await dialog(a.page).getByLabel("Email address").fill(kim);
      await pick(a.page, dialog(a.page).getByRole("combobox"), "Viewer");
      await button(a.page, "Send invitation").click();
      if (again) {
        await dialog(a.page).getByText("already has an invitation waiting").waitFor();
        await button(a.page, "Cancel").click();
      } else await row(a.page, kim).getByText("as Viewer").waitFor();
    }

    // Kim opens the link signed out: told what it is for, and nothing has happened yet. The secret has left the address.
    const ctx = await visitor();
    const k = await ctx.newPage();
    const link = await inviteLink(kim, had);
    await k.goto(link);
    await see(k, "Join Northwind Story");
    await see(k, `${maya} invited you as Viewer.`);
    await see(k, `To join, sign in as ${kim}`);
    assert.equal(new URL(k.url()).hash, "");
    assert.ok(!k.url().includes(link.split("token=")[1]));
    assert.equal(await k.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).then((x) => x.includes(link.split("token=")[1])), false, "the secret is not stored");
    await k.getByRole("button", { name: "Sign in to join" }).or(k.getByRole("link", { name: "Sign in to join" })).click();
    await k.waitForURL((u) => u.pathname === "/sign-in");
    assert.equal((await codeSignIn(s, k, kim, "here")).pathname, "/welcome");
    await button(k, "Skip for now").click();
    // Back at the invitation, signed in and still not a member until the button is pressed.
    await see(k, `You are signed in as ${kim}.`);
    assert.equal(roleIn(org, kim), undefined);
    await button(k, "Join").click();
    await see(k, "You joined Northwind Story");
    assert.equal(roleIn(org, kim), "viewer");
    // The link is used up.
    await k.goto("about:blank");
    await k.goto(link);
    await see(k, "This invitation does not work");

    // A Viewer sees the people and no control over them.
    await k.goto(`${s.base}/settings/members`);
    await row(k, maya).waitFor();
    for (const name of [/^Invite/, /^Remove/, /^Send again/]) assert.equal(await button(k, name).count(), 0, String(name));
    assert.equal(await k.getByRole("combobox").count(), 0);
    assert.equal(await k.getByText("Waiting to join").count(), 0);
    await k.getByRole("link", { name: "General" }).click();
    await see(k, "Your role");
    for (const name of ["Save", "Choose a person", "Delete organization"]) assert.equal(await button(k, name).count(), 0, name);

    // Switch from the sidebar, by keyboard, and back.
    const own = one<{ name: string }>("select o.name from organization o join member m on m.organization_id = o.id where m.user_id = ? and m.role = 'owner'", idOf(kim)).name;
    await switcher(k, "Northwind Story").focus();
    await k.keyboard.press("Enter");
    await k.getByRole("menuitemradio", { name: new RegExp(own) }).waitFor();
    assert.equal(await k.getByRole("menuitemradio").count(), 2);
    while (!(await k.getByRole("menuitemradio", { name: new RegExp(own) }).evaluate((e) => e.hasAttribute("data-highlighted")))) await k.keyboard.press("ArrowDown");
    await k.keyboard.press("Enter");
    await switcher(k, own).waitFor();
    assert.equal(one<{ a: string }>("select active_organization_id as a from session where user_id = ?", idOf(kim)).a, orgId(own));

    // Maya makes Kim an Admin.
    await a.page.reload();
    await pick(a.page, a.page.getByRole("combobox", { name: `Role of ${kim}` }), "Admin");
    await see(a.page, `${kim}: Admin`);
    assert.equal(roleIn(org, kim), "admin");

    // Hand over with an old sign-in: a code typed into the same dialog, which then can hand over. The person picked and
    // the organization stay as they were.
    makeOld(maya);
    await a.page.getByRole("link", { name: "General" }).click();
    await button(a.page, "Choose a person").click();
    await pick(a.page, dialog(a.page).getByRole("combobox"), new RegExp(kim));
    await dialog(a.page).getByText(`${kim} becomes the Owner and you become an Admin.`).waitFor();
    await button(a.page, "Hand over").click();
    await dialog(a.page).getByText("this step needs a new one").waitFor();
    assert.equal(await button(a.page, "Hand over").count(), 0);
    const before = mailCount(s, maya);
    const sessions = () => one<{ n: number }>("select count(*) as n from session where user_id = ?", idOf(maya)).n;
    const had2 = sessions();
    await button(a.page, "Email me a code").click();
    await dialog(a.page).getByText(`A code is on its way to ${maya}`).waitFor();
    await typeCode(a.page, await codeFor(s, maya, before));
    await dialog(a.page).getByText("You are signed in again").waitFor();
    assert.equal(roleIn(org, maya), "owner", "nothing has changed yet");
    assert.equal(a.ctx.pages().length, 1);
    await button(a.page, "Hand over").click();
    await see(a.page, `${kim} is now the Owner`);
    assert.deepEqual([roleIn(org, maya), roleIn(org, kim)], ["admin", "owner"]);
    await gone(a.page, "Delete organization");
    // The list of devices, opened straight after, does not keep the session that was replaced.
    await a.page.getByRole("link", { name: "Sign-in and devices" }).click();
    await see(a.page, "This device");
    await gone(a.page, /Sign out: Another device/);
    assert.equal(sessions(), had2, "the new sign-in took the place of the old one");
    await a.page.getByRole("link", { name: "General" }).click();

    // Kim, now the Owner, removes Sam.
    await switcher(k, own).click();
    await k.getByRole("menuitemradio", { name: /Northwind Story/ }).click();
    await switcher(k, "Northwind Story").waitFor();
    await k.getByRole("link", { name: "Members" }).click();
    await button(k, "Remove Sam Rivera").click();
    await dialog(k).getByText(`${sam} can no longer see Northwind Story`).waitFor();
    await dialog(k).getByRole("button", { name: "Remove" }).click();
    await row(k, sam).waitFor({ state: "detached" });
    assert.equal(roleIn(org, sam), undefined);

    // Maya leaves.
    await a.page.getByRole("link", { name: "Organizations" }).click();
    assert.equal(await button(a.page, "Leave Maya's own").count(), 0, "an Owner is not offered to leave");
    await button(a.page, "Leave Northwind Story").click();
    await dialog(a.page).getByRole("button", { name: "Leave" }).click();
    await row(a.page, "Northwind Story").waitFor({ state: "detached" });
    assert.equal(roleIn(org, maya), undefined);
    await switcher(a.page, "Maya's own").waitFor();

    // Kim deletes it.
    await k.getByRole("link", { name: "General" }).click();
    await button(k, "Delete organization").click();
    await dialog(k).getByText("Northwind Story, its walls and its waiting invitations are removed now").waitFor();
    await dialog(k).getByRole("button", { name: "Delete organization" }).click();
    await k.waitForURL(`${s.base}/settings/organizations`);
    await row(k, "Northwind Story").waitFor({ state: "detached" });
    assert.equal(orgId("Northwind Story"), undefined);
    await Promise.all([a.ctx.close(), ctx.close()]);
  });

  test("an invitation opened by someone else says so and joins nobody; the right person can decline it", async () => {
    const lee = person("Lee Novak", "lee.other@example.com", "Lee's own");
    const ari = person("Ari Kaya", "ari.other@example.com", "Ari's own");
    const bo = person("Bo Lund", "bo.other@example.com", "Bo's own");
    const l = await signedIn(lee, "/settings/members");
    const had = mailCount(s, ari);
    await button(l.page, "Invite people").click();
    await dialog(l.page).getByLabel("Email address").fill(ari);
    await button(l.page, "Send invitation").click();
    await row(l.page, ari).waitFor();

    const b = await signedIn(bo, "/");
    await b.page.goto(await inviteLink(ari, had));
    await see(b.page, `You are signed in as ${bo}, and this invitation is for ${ari}`);
    assert.equal(await button(b.page, "Join").count(), 0);
    await b.page.reload();
    await see(b.page, `There is no such invitation for ${bo}`);
    // Another link opened in the same tab is read too.
    await b.page.goto(await inviteLink(ari, had));
    await button(b.page, "Sign out and sign in again").click();
    await b.page.waitForURL((u) => u.pathname === "/sign-in");
    await codeSignIn(s, b.page, ari, "here");
    await button(b.page, "Decline").click();
    await see(b.page, "Invitation declined");
    await l.page.reload();
    await see(l.page, "No invitations waiting");
    assert.equal(roleIn(orgId("Lee's own")!, ari), undefined);

    // Invited again, Ari finds it in the settings and joins there.
    await button(l.page, "Invite people").click();
    await dialog(l.page).getByLabel("Email address").fill(ari);
    await button(l.page, "Send invitation").click();
    await row(l.page, ari).waitFor();
    // Sent again, then cancelled, then sent once more.
    const sent = mailCount(s, ari);
    await button(l.page, `Send again to ${ari}`).click();
    assert.ok(await until(() => mailCount(s, ari) > sent));
    await b.page.goto(`${s.base}/settings/organizations`);
    await button(b.page, "Join Lee's own").click();
    await see(b.page, "You joined Lee's own");
    assert.equal(roleIn(orgId("Lee's own")!, ari), "member");
    await Promise.all([l.ctx.close(), b.ctx.close()]);
  });

  test("names, one other device, disconnecting a sign-in, cancelling an invitation", async () => {
    const pat = person("Pat Olsen", "pat.small@example.com", "Pat's own");
    run("insert into account (id, account_id, provider_id, user_id, created_at, updated_at) values (?, 'g-pat', 'google', ?, ?, ?)", crypto.randomUUID(), idOf(pat), Date.now(), Date.now());
    await signIn(s, pat);
    const { ctx, page } = await signedIn(pat, "/settings/profile");
    await page.getByLabel("Your name").fill("Pat Olsen-Berg");
    await button(page, "Save").click();
    await button(page, /Pat Olsen-Berg/).waitFor(); // the sidebar's foot
    assert.equal(one<{ name: string }>("select name from user where email = ?", pat).name, "Pat Olsen-Berg");

    await page.getByRole("link", { name: "Sign-in and devices" }).click();
    await button(page, "Disconnect Google").click();
    await dialog(page).getByText("You can no longer sign in here with Google").waitFor();
    await button(page, "Disconnect").click();
    await button(page, "Connect Google").waitFor();
    await button(page, /Sign out: Another device/).click();
    await dialog(page).getByRole("button", { name: "Sign out" }).click();
    await gone(page, /Sign out: Another device/);
    assert.equal(one<{ n: number }>("select count(*) as n from session where user_id = ?", idOf(pat)).n, 1);

    await page.getByRole("link", { name: "General" }).click();
    await see(page, "This is your only organization, so it cannot be deleted.");
    assert.equal(await button(page, "Delete organization").count(), 0);
    await page.getByLabel("Organization name").fill("Olsen Status");
    await button(page, "Save").click();
    await switcher(page, "Olsen Status").waitFor();

    await page.getByRole("link", { name: "Members" }).click();
    await button(page, "Invite people").click();
    await dialog(page).getByLabel("Email address").fill("nobody.small@example.com");
    await button(page, "Send invitation").click();
    await button(page, "Cancel the invitation to nobody.small@example.com").click();
    await button(page, "Cancel invitation").click();
    await see(page, "No invitations waiting");
    await ctx.close();
  });

  test("an error says what happened and can be tried again; each screen fits a phone", async () => {
    const eve = person("Eve With A Rather Long Name Indeed Okonkwo-Lindqvist", "eve.with.a.long.address.indeed@example.com", "The Organization With The Longest Name Anyone Would Give It");
    const { ctx, page } = await signedIn(eve, "/settings/profile", { width: 390 });
    for (const screen of ["profile", "devices", "organizations", "general", "members"]) {
      await page.goto(`${s.base}/settings/${screen}`);
      await page.locator("section li").first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, `${screen} at 390px`);
    }
    await page.route("**/api/organizations/*/members", (r) => r.abort());
    await page.reload();
    await see(page, "The server could not be reached");
    await page.unroute("**/api/organizations/*/members");
    await button(page, "Try again").click();
    await row(page, eve).waitFor();
    await ctx.close();
  });

  test("screenshots", { skip: !shots }, async () => {
    const maya = person("Maya Chen", "maya@example.com", "Maya's own", 96 * DAY);
    const org = makeOrg("Northwind Platform");
    join(org, maya, "owner", Date.now() - 90 * DAY);
    for (const [name, email, role, ago] of [["Sam Rivera", "sam@example.com", "admin", 80], ["Jo Park", "jo@example.com", "member", 61], ["Alex Lind", "alex@example.com", "viewer", 12]] as const) {
      person(name, email, name === "Sam Rivera" ? "Fieldline" : `${name}'s own`, 85 * DAY);
      join(org, email, role, Date.now() - ago * DAY);
    }
    const acme = makeOrg("Acme Support");
    join(acme, "jo@example.com", "owner");
    join(acme, "sam@example.com", "admin");
    join(acme, maya, "member", Date.now() - 20 * DAY);
    run("insert into account (id, account_id, provider_id, user_id, created_at, updated_at) values (?, 'g-maya', 'google', ?, ?, ?)", crypto.randomUUID(), idOf(maya), Date.now(), Date.now());
    const send = async (email: string, organization: string, role: string, by: string) => {
      const had = mailCount(s, email);
      const { ctx, page } = await signedIn(by, "/settings/members", undefined, await openedIn(by, orgId(organization)!));
      await button(page, "Invite people").click();
      await dialog(page).getByLabel("Email address").fill(email);
      await pick(page, dialog(page).getByRole("combobox"), role);
      await button(page, "Send invitation").click();
      await row(page, email).waitFor();
      await ctx.close();
      return inviteLink(email, had);
    };
    await send("kim@example.com", "Northwind Platform", "Member", maya);
    run("update invitation set created_at = created_at - ? where email = 'kim@example.com'", DAY);
    const fieldline = await send(maya, "Fieldline", "Viewer", "sam@example.com");
    run("delete from session");
    await signIn(s, maya);
    run("update session set created_at = ?, updated_at = ? where user_id = ?", Date.now() - 3 * DAY, Date.now() - DAY, idOf(maya));
    const cookie = await openedIn(maya, org);

    for (const dark of [true, false])
      for (const width of [1280, 390]) {
        const tag = `${dark ? "dark" : "light"}-${width}`;
        const { ctx, page } = await signedIn(maya, "/settings/general", { dark, width, height: width === 390 ? 844 : 800 }, cookie);
        for (const screen of ["profile", "devices", "organizations", "general", "members"]) {
          await page.goto(`${s.base}/settings/${screen}`);
          await page.locator("section li").first().waitFor();
          await page.waitForLoadState("networkidle");
          await page.screenshot({ path: `${shots}/${screen}-${tag}.png` });
        }
        if (width === 1280) {
          await switcher(page, "Northwind Platform").click();
          await page.getByRole("menuitemradio").first().waitFor();
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${shots}/switcher-${tag}.png` });
          await page.keyboard.press("Escape");
        }
        for (const [name, screen, press] of [["dialog-remove", "members", "Remove Sam Rivera"], ["dialog-invite", "members", "Invite people"], ["dialog-delete-account", "profile", "Delete my account"], ["dialog-hand-over", "general", "Choose a person"]]) {
          await page.goto(`${s.base}/settings/${screen}`);
          await button(page, press).click();
          await dialog(page).waitFor();
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${shots}/${name}-${tag}.png` });
        }
        await page.goto(fieldline);
        await button(page, "Join").waitFor();
        await page.screenshot({ path: `${shots}/invitation-signed-in-${tag}.png` });
        await ctx.close();
        const out = await visitor({ dark, width, height: width === 390 ? 844 : 800 });
        const p = await out.newPage();
        await p.goto(fieldline);
        await p.getByText("Sign in to join").waitFor();
        await p.screenshot({ path: `${shots}/invitation-signed-out-${tag}.png` });
        await out.close();
      }
  });
});
