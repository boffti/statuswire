// Test only: a real browser as a visitor of one install, for the suites that press the pages' own buttons.
import type { Browser, BrowserContext, Page } from "playwright-core";
import { codeFor, freshIp, mailCount, type Server } from "./harness.ts";

// A browser that only talks to this install and the stub: the wall's own calls to status feeds are cut off, and the
// two sign-in pages of Google and GitHub are answered by the stub.
export type ContextOptions = { dark?: boolean; width?: number; height?: number };
export async function makeContext(browser: Browser, stubUrl: string, s: Server, opts: ContextOptions = {}): Promise<BrowserContext> {
  // Each browser is its own visitor, with its own address for the limits (see CLIENT_IP_HEADER in harness.ts).
  const ctx = await browser.newContext({ colorScheme: opts.dark ? "dark" : "light", viewport: { width: opts.width ?? 1280, height: opts.height ?? 860 }, extraHTTPHeaders: { "x-test-ip": freshIp() } });
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === s.base || url.origin === stubUrl) return route.continue();
    if (url.href.startsWith("https://accounts.google.com/o/oauth2/v2/auth")) return route.fulfill({ status: 302, headers: { location: `${stubUrl}/google/authorize${url.search}` } });
    if (url.href.startsWith("https://github.com/login/oauth/authorize")) return route.fulfill({ status: 302, headers: { location: `${stubUrl}/github/authorize${url.search}` } });
    return route.abort();
  });
  return ctx;
}

// The boxes a code goes in: typing starts in the first one, and moves on by itself.
export const boxes = (page: Page) => page.locator("[data-slot=otp-field-input]");
export async function typeCode(page: Page, code: string) {
  await boxes(page).first().click();
  await page.keyboard.type(code);
}

// Sign in with a code by email, all in this tab, starting from `from` (the sign-in page, or one with ?next=). Returns
// where it landed.
export async function codeSignIn(s: Server, page: Page, email: string, from = "/sign-in"): Promise<URL> {
  if (from !== "here") await page.goto(`${s.base}${from}`);
  const before = mailCount(s, email);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByText("Check your email").waitFor();
  await typeCode(page, await codeFor(s, email, before));
  await page.waitForURL((u) => u.pathname !== "/sign-in");
  return new URL(page.url());
}
