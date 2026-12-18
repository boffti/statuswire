// Run: node --experimental-strip-types --no-warnings lib/wall-link.check.ts
// The wall code round-trips any set and refuses damaged ones; every vendor a person can add has a number, and this copy
// of the numbers matches the feed service's own (lib/numbers.json there is the source of truth).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { POPULAR } from "./feeds.ts";
import numbers from "./numbers.json" with { type: "json" };
import { decodeWall, encodeWall } from "./wall-link.ts";

const NUM = numbers as Record<string, number>;
const values = Object.values(NUM);
for (const s of POPULAR) assert.ok(s.id in NUM, `${s.id} has no number in lib/numbers.json`);
assert.equal(new Set(values).size, values.length, "a number is used twice");
assert.deepEqual(values.toSorted((a, b) => a - b), values.map((_, i) => i), "numbers must run 0, 1, 2 ... with no gaps");

// The feed service's file, when its repo sits next to this one (or FEEDS_REPO says where it is).
const theirs = `${process.env.FEEDS_REPO ?? "../statuswire-feeds"}/lib/numbers.json`;
if (existsSync(theirs)) assert.deepEqual(NUM, JSON.parse(readFileSync(theirs, "utf8")), `lib/numbers.json differs from ${theirs}`);
else console.log(`wall-link: ${theirs} not found, so the copy was not compared`);

// A seeded generator, so a failure can be repeated.
let seed = 42;
const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const all = POPULAR.map((s) => NUM[s.id]);
const pick = (n: number) => all.toSorted(() => rand() - 0.5).slice(0, n).sort((a, b) => a - b);

const sizes: Record<number, number> = {};
const walls = [[], [0], [437], pick(1), pick(20), pick(50), pick(100), all.toSorted((a, b) => a - b), ...Array.from({ length: 300 }, () => pick(Math.floor(rand() * all.length)))];
for (const w of walls) {
  const code = encodeWall(w.toSorted(() => rand() - 0.5));
  assert.deepEqual(decodeWall(code), { numbers: w }, code);
  sizes[w.length] = Math.max(sizes[w.length] ?? 0, code.length);
  // Every cut and every one-character change is refused.
  for (let i = 0; i < code.length; i++) {
    assert.ok(decodeWall(code.slice(0, i)).error || decodeWall(code.slice(0, i)).unknownVersion !== undefined, `cut ${code} at ${i}`);
    for (const c of "AgQ_-z9") {
      if (c === code[i]) continue;
      const bad = code.slice(0, i) + c + code.slice(i + 1);
      const d = decodeWall(bad);
      assert.ok(d.error || d.unknownVersion !== undefined, `${bad} from ${code} was accepted`);
    }
  }
}
assert.ok(sizes[20] <= 26 && sizes[50] <= 44 && sizes[100] <= 64 && sizes[all.length] <= 80, JSON.stringify(sizes));

// Order is not kept; repeats collapse; garbage and other versions are told apart.
assert.equal(encodeWall([5, 1, 3]), encodeWall([3, 5, 1, 1]));
assert.ok(decodeWall("hello world").error);
assert.ok(decodeWall("").error);
assert.equal(decodeWall(encodeWall([1, 2]).replace(/^A/, "B")).unknownVersion, 5);
// A number this version does not know still decodes; the page skips it and says how many.
assert.deepEqual(decodeWall(encodeWall([3, 900])).numbers, [3, 900]);

console.log(`wall-link: all checks passed. Longest code for 1, 20, 50, 100 and all ${all.length}: ${[1, 20, 50, 100, all.length].map((n) => sizes[n]).join(", ")}`);
