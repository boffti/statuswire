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

// A new seed each run, so every run tries other walls; it is printed, and WALL_SEED repeats a failed run.
const SEED = Number(process.env.WALL_SEED ?? Math.floor(Math.random() * 2 ** 31));
let seed = SEED;
const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const all = POPULAR.map((s) => NUM[s.id]);
const pick = (n: number) => all.toSorted(() => rand() - 0.5).slice(0, n).sort((a, b) => a - b);

const sizes: Record<number, number> = {};
const walls = [[], [0], [437], pick(1), pick(20), pick(50), pick(100), all.toSorted((a, b) => a - b), ...Array.from({ length: 300 }, () => pick(Math.floor(rand() * all.length)))];
for (const w of walls) {
  const code = encodeWall(w.toSorted(() => rand() - 0.5));
  assert.deepEqual(decodeWall(code), { numbers: w }, code);
  sizes[w.length] = Math.max(sizes[w.length] ?? 0, code.length);
  // Every cut and every one-character change is refused. A cut, because the code says how long it is.
  for (let i = 0; i < code.length; i++) {
    assert.ok(decodeWall(code.slice(0, i)).error || decodeWall(code.slice(0, i)).unknownVersion !== undefined, `cut ${code} at ${i} (WALL_SEED=${SEED})`);
    for (const c of "AgQ_-z9") {
      if (c === code[i]) continue;
      const bad = code.slice(0, i) + c + code.slice(i + 1);
      const d = decodeWall(bad);
      assert.ok(d.error || d.unknownVersion !== undefined, `${bad} from ${code} was accepted (WALL_SEED=${SEED})`);
    }
  }
}
// A typical wall (20 vendors) keeps a short link. No wall is longer than a bitmap of one bit a vendor plus the version,
// length and check bytes, in base64: that bound grows with the catalogue, and a wall of every vendor reaches it.
assert.ok(sizes[20] <= 80, JSON.stringify(sizes));
const longest = Math.ceil(((all.length + 1) / 8 + 5) * 4 / 3);
for (const [n, len] of Object.entries(sizes)) assert.ok(len <= longest, `${n} vendors: ${len} characters, over ${longest}`);

// Links written as version 1, before the length was added, still open the wall they were made for, and are not
// mistaken for damage. One-character changes to them are still refused (the check code catches any 6 bits).
const V1: [string, number[]][] = [["AWgRAN5a", [0, 5, 437]], ["AUjCEIQhCEHYADwEwJhQ", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 40, 41, 200, 300, 400]]];
for (const [code, numbers] of V1) {
  assert.deepEqual(decodeWall(code), { numbers }, code);
  assert.notEqual(encodeWall(numbers), code, "new links are written as version 2");
  for (let i = 0; i < code.length; i++) for (const c of "AgQ_-z9") {
    if (c === code[i]) continue;
    const d = decodeWall(code.slice(0, i) + c + code.slice(i + 1));
    assert.ok(d.error || d.unknownVersion !== undefined, `${code} changed at ${i} was accepted`);
  }
}

// Order is not kept; repeats collapse; garbage and other versions are told apart.
assert.equal(encodeWall([5, 1, 3]), encodeWall([3, 5, 1, 1]));
assert.ok(decodeWall("hello world").error);
assert.ok(decodeWall("").error);
const withVersion = (code: string, v: number) => {
  const b = Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  b[0] = v;
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
assert.equal(decodeWall(withVersion(encodeWall([1, 2]), 3)).unknownVersion, 3);
// A number this version does not know still decodes; the page skips it and says how many.
assert.deepEqual(decodeWall(encodeWall([3, 900])).numbers, [3, 900]);

console.log(`wall-link: all checks passed (WALL_SEED=${SEED}). Longest code for 1, 20, 50, 100 and all ${all.length}: ${[1, 20, 50, 100, all.length].map((n) => sizes[n]).join(", ")}`);
