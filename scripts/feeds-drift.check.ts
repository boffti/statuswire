// Run: node --experimental-strip-types --no-warnings scripts/feeds-drift.check.ts
// The wall and the feed service (statuswire-feeds) each keep their own copy of the catalogue, the vendor numbers, the
// adapters and the feed parser. This compares them, so that one cannot change without the other. It needs the other repo
// next to this one (or FEEDS_REPO says where it is). Without it nothing is compared, unless FEEDS_REPO is set: then a
// missing repo fails. CI sets it. A change to any of these goes into statuswire-feeds first.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repo = resolve(process.env.FEEDS_REPO ?? "../statuswire-feeds");
if (!process.env.FEEDS_REPO && !existsSync(repo)) {
  console.log(`feeds-drift: ${repo} not found, so nothing was compared`);
  process.exit(0);
}
const file = (root: string, path: string) => readFileSync(`${root}/${path}`, "utf8");

for (const path of ["lib/numbers.json", "lib/catalog.json"])
  assert.deepEqual(JSON.parse(file(".", path)), JSON.parse(file(repo, path)), `${path} differs from statuswire-feeds`);
// The one difference allowed: the feed service exports a name the wall does not.
const bare = (s: string) => s.replace(/^export /gm, "");
assert.equal(bare(file(".", "lib/adapters.ts")), bare(file(repo, "lib/adapters.ts")), "lib/adapters.ts differs from statuswire-feeds");

// parse.ts differs on purpose (the feed service also keeps ids and update texts), so what is compared is how each one
// reads the same feeds.
type Parser = typeof import("../lib/parse.ts");
const wall: Parser = await import("../lib/parse.ts");
const theirs: Parser = await import(pathToFileURL(`${repo}/lib/parse.ts`).href);

const NOW = Date.parse("2026-12-15T12:00:00Z");
const entry = (title: string, body: string, link: number, hoursAgo = 1) =>
  `<item><title>${title}</title><description>${body}</description><link>https://example.com/${link}</link><pubDate>${new Date(NOW - hoursAgo * 3_600_000).toUTCString()}</pubDate></item>`;
const rss = (...items: string[]) => `<rss version="2.0"><channel><title>x</title>${items.join("")}</channel></rss>`;
const cases: [string, string, number?][] = [
  ["an open incident", rss(entry("API errors", "Investigating - We are looking into it", 1))],
  ["a resolved incident", rss(entry("API errors", "Resolved - Fixed.", 1))],
  ["announced maintenance", rss(entry("Database upgrade", "Scheduled - We will upgrade the database", 1))],
  ["completed maintenance with no status word", rss(entry("Database work", "The scheduled maintenance has been completed.", 1))],
  ["a moved maintenance window", rss(entry("Scheduled maintenance update", "Update - The window has moved.", 1))],
  ["several entries for one event", rss(entry("Sync delays", "This issue has been resolved.", 1), entry("Sync delays", "We are investigating.", 1, 2))],
];
// The feed service's sample feeds, each read an hour after its newest entry.
for (const name of readdirSync(`${repo}/lib/samples`).filter((n) => n.endsWith(".xml"))) {
  const xml = file(repo, `lib/samples/${name}`);
  Date.now = () => NOW;
  const newest = Math.max(...theirs.readFeed(xml).items.map((i) => i.date.getTime()).filter(Number.isFinite));
  cases.push([name, xml, newest + 3_600_000]);
}

const read = (p: Parser, xml: string) => {
  const feed = p.readFeed(xml);
  return { now: p.currentState(feed), items: feed.items.map(({ title, phase, update, state, kind, upcoming, start, end }) => ({ title, phase, update, state, kind, upcoming, start, end })) };
};
for (const [name, xml, now = NOW] of cases) {
  Date.now = () => now; // both parsers judge an entry's age against the clock
  assert.deepEqual(read(wall, xml), read(theirs, xml), `lib/parse.ts reads "${name}" differently from statuswire-feeds`);
}
console.log(`feeds-drift: numbers, catalogue, adapters and ${cases.length} feeds read the same`);
