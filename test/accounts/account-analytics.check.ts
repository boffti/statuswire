// Builds MODE=accounts into out/ with both analytics variables set, then runs each page's own analytics script at that
// page's address: no account page may load either page-view script, and the wall's pages still load both. The sign-in
// link page holds the link's token in its address until its button is pressed, and an invitation is opened with one too.
// Run: pnpm test:account-analytics (leaves that build in out/).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
const env = {
  ...process.env,
  MODE: "accounts",
  STATICWALL: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_CF_ANALYTICS_TOKEN: "checktoken123",
  NEXT_PUBLIC_GOATCOUNTER_URL: "https://check.goatcounter.example/count",
};
const build = spawnSync(join(root, "node_modules/.bin/next"), ["build"], { cwd: root, env, encoding: "utf8" });
if (build.status !== 0) {
  console.error(build.stdout, build.stderr);
  process.exit(1);
}

// What each page's inline analytics script adds when the page is opened at `path`. Every page carries the same script
// (the layout's); it checks the address first (components/analytics.ts). The page's React data (self.__next_f) holds a
// copy of it as text, which never runs.
function added(page: string, path: string) {
  const html = readFileSync(join(root, "out", page), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((js) => js.includes("gc.zgo.at") && !js.startsWith("self.__next_f"));
  if (scripts.length !== 1) return [`${scripts.length} analytics scripts`];
  const out: string[] = [];
  const document = { createElement: () => { const a: Record<string, string> = {}; return { setAttribute: (k: string, v: string) => (a[k] = v), a }; }, body: { appendChild: (s: { a: Record<string, string> }) => out.push(s.a.src) } };
  new Function("location", "document", scripts[0])({ pathname: path }, document);
  return out;
}

const problems: string[] = [];
for (const [page, path] of [["sign-in.html", "/sign-in"], ["sign-in/link.html", "/sign-in/link"], ["welcome.html", "/welcome"], ["account.html", "/account"], ["members.html", "/members"], ["setup.html", "/setup"], ["invitation.html", "/invitation"], ...["profile", "devices", "organizations", "general", "members"].map((s) => [`settings/${s}.html`, `/settings/${s}`])]) {
  const got = added(page, path);
  if (got.length) problems.push(`${path} loads ${got.join(", ")}`);
}
for (const [page, path] of [["index.html", "/"], ["catalog.html", "/catalog"]]) {
  const got = added(page, path);
  if (got.length !== 2) problems.push(`${path} loads ${got.join(", ") || "nothing"}, not both counters`);
}
if (problems.length) {
  console.error(`account analytics: ${problems.join("\n")}`);
  process.exit(1);
}
console.log("account analytics: no page-view script on any account page; the wall's pages keep theirs");
