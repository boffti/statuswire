// Run: node --experimental-strip-types --no-warnings scripts/licences.ts > licences.txt
// The licence texts of the npm packages in the wall's image, for the image (Dockerfile). `next build` copies the code it
// needs and leaves the licence files behind; the licences ask for them to travel with the code.
// ponytail: every package the wall's dependencies pull in, not only those the bundler kept, so it lists a few too many.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const read = (dir: string) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string; version: string; license?: string; dependencies?: object; optionalDependencies?: object };
const root = process.cwd();
// The accounts server's own dependencies: its image keeps node_modules whole (server/Dockerfile), and the wall has none of them.
const SERVER = ["@hono/node-server", "@hono/zod-openapi", "aws4fetch", "better-auth", "better-sqlite3", "drizzle-orm", "hono", "nodemailer"];
// Not in the wall's image: the Dockerfile leaves them out.
const LEFT_OUT = /^(sharp$|@img\/)/;
// Build tools whose CSS ends up in the pages.
const CSS = ["tailwindcss", "tw-animate-css"];

function find(from: string, name: string): string | undefined {
  for (let d = from; ; d = dirname(d)) {
    const at = join(d, "node_modules", name);
    if (existsSync(join(at, "package.json"))) return realpathSync(at);
    if (d === dirname(d)) return undefined;
  }
}
// Next carries other projects inside itself (dist/compiled), each with its licence beside it, so look in every folder.
function licences(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : licences(at);
    return /^(licen[cs]es?|notice|copying)(\.(md|txt|markdown)|-[\w.]+)?$/i.test(e.name) ? [at] : [];
  });
}

const seen = new Map<string, string>();
const queue: [string, string][] = [...Object.keys(read(root).dependencies ?? {}).filter((n) => !SERVER.includes(n)), ...CSS].map((n) => [root, n]);
for (let next = queue.pop(); next; next = queue.pop()) {
  const dir = find(...next);
  if (!dir || seen.has(dir) || LEFT_OUT.test(next[1])) continue;
  const p = read(dir);
  seen.set(dir, `${p.name} ${p.version}`);
  for (const n of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) queue.push([dir, n]);
}

const rule = "=".repeat(80);
const out = ["Licences of the npm packages in this image. statuswire's own is in LICENSE; code copied into it, and its fonts, are in THIRD_PARTY_NOTICES.md."];
for (const [dir, name] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) {
  const files = licences(dir);
  out.push(`${rule}\n${name} (${read(dir).license ?? "no licence named"})`);
  if (!files.length) out.push("The package has no licence file of its own.");
  const texts = new Map<string, string[]>(); // the same text once, under every place it was found
  for (const f of files) {
    const text = readFileSync(f, "utf8").trim();
    texts.set(text, [...(texts.get(text) ?? []), relative(dir, f)]);
  }
  for (const [text, at] of texts) out.push(`--- ${at.join(", ")}\n${text}`);
}
console.log(out.join("\n\n"));
