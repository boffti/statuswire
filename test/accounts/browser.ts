// Test only: a real browser as a visitor of one install, for the suites that press the pages' own buttons.
import type { Browser, BrowserContext, Page } from "playwright-core";
import { freshIp, mailCount, mailFor, type Server } from "./harness.ts";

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

// Sign in with an emailed link, starting from `from` (the sign-in page, or one with ?next=). Returns where it landed.
export async function linkSignIn(s: Server, page: Page, email: string, from = "/sign-in"): Promise<URL> {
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
