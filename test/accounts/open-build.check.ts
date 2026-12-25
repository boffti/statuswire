// After an Open build (`pnpm build:static` with no MODE): out/ has no account pages and no account code.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const out = new URL("../../out", import.meta.url).pathname;
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const all = files(out);
const problems: string[] = [];

for (const page of ["sign-in.html", "welcome.html", "account.html", "members.html", "setup.html", "invitation.html", "settings/profile.html", "settings/devices.html", "settings/organizations.html", "settings/general.html", "settings/members.html"]) if (all.includes(join(out, page))) problems.push(`out/${page} exists`);
const marks = ["/api/me", "/api/auth", "/api/sign-in", "/api/organization", "/api/account", "/api/invitations", "statuswire:code-step", "__Host-sw_ask", "statuswire:used-sign-in", "statuswire:account-walls", "statuswire:walls-copied", "__Host-sw_session", "better-auth", "Sign out all others", "Hand over", "Invite people", "Skip for now", "challenges.cloudflare.com", "You are a Viewer in"];
for (const f of all.filter((f) => /\.(html|js|txt|json)$/.test(f))) {
  const text = readFileSync(f, "utf8");
  for (const m of marks) if (text.includes(m)) problems.push(`${f.slice(out.length + 1)} contains ${m}`);
}

if (problems.length) {
  console.error(`open build: ${problems.join("\n")}`);
  process.exit(1);
}
console.log(`open build: ${all.length} files, no account pages or account code`);
