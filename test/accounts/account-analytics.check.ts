// Builds MODE=accounts into out/ with both analytics variables set, then checks that no account page has either
// page-view script. The sign-in link page holds the link's token in its address until its button is pressed.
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

const marks = ["static.cloudflareinsights.com", "gc.zgo.at", "checktoken123", "check.goatcounter.example"];
const problems: string[] = [];
for (const page of ["sign-in.html", "sign-in/link.html", "welcome.html", "account.html", "setup.html"]) {
  const html = readFileSync(join(root, "out", page), "utf8");
  for (const m of marks) if (html.includes(m)) problems.push(`out/${page} contains ${m}`);
}
if (problems.length) {
  console.error(`account analytics: ${problems.join("\n")}`);
  process.exit(1);
}
console.log("account analytics: no page-view script on any account page");
