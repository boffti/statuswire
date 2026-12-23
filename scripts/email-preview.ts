// Run: node --experimental-strip-types --no-warnings scripts/email-preview.ts [folder]
// Writes every email statuswire sends as a file, HTML and plain text, to open and look at. Nothing is sent. Without a
// folder it uses one in the system's temporary files. Emails have no pictures, so the files are exactly what is sent.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invitation, signInCode } from "../server/email-templates.ts";
import { LIMITS } from "../server/limits.ts";

const code = { code: "482913", minutes: LIMITS.signInCodeSeconds / 60, host: "app.statuswire.foo" };
const emails = [
  signInCode({ ...code, why: "sign-in" }),
  signInCode({ ...code, why: "confirm" }),
  signInCode({ ...code, why: "setup", host: "statuswire.example" }),
  invitation({ url: "https://app.statuswire.foo/invitation#token=Zk3vQ9xT-hY2mWc7LrB_dN5sPfA8uJeG1oXiKtR6yVw", from: "sam@statuswire.example", role: "Member", days: LIMITS.invitationSeconds / 86400 }),
];

const folder = process.argv[2] ?? join(tmpdir(), "statuswire-emails");
mkdirSync(folder, { recursive: true });
for (const { template, subject, text, html } of emails) {
  writeFileSync(join(folder, `${template}.html`), html);
  writeFileSync(join(folder, `${template}.txt`), `Subject: ${subject}\n\n${text}`);
}
console.log(`email-preview: ${emails.length} emails written to ${folder}`);
