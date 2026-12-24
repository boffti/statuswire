// Run: node --experimental-strip-types --no-warnings lib/wall-link.check.ts
// The wall code round-trips any set and refuses damaged ones; every vendor a person can add has a number, and this copy
// of the numbers matches the feed service's own (lib/numbers.json there is the source of truth).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { POPULAR } from "./feeds.ts";
import numbers from "./numbers.json" with { type: "json" };
import { decodeWall, encodeWall, fingerprint, type Prints, printsOf } from "./wall-link.ts";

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
assert.equal(decodeWall(withVersion(encodeWall([1, 2]), 4)).unknownVersion, 4);
// A number this version does not know still decodes; the page skips it and says how many.
assert.deepEqual(decodeWall(encodeWall([3, 900])).numbers, [3, 900]);

// ---------- chosen parts (version 3) ----------

// The fingerprint is in every link with chosen parts, so these values can never change.
for (const [key, print] of [["API", 42071], ["API Requests", 11547], ["Europe / Frankfurt", 16916], ["Europe / Frankfurt, Germany - (FRA)", 2555], ["Zürich 東京", 28999]] as const)
  assert.equal(fingerprint(key), print, `the fingerprint of ${key} changed: every link already made would stop matching`);

// A wall with no chosen parts keeps the version 2 code it always had: these were written before version 3 existed.
const V2: [string, number[]][] = [["AgEAww", []], ["AgEI-w", [0]], ["AgGqnA", [1, 3, 5]], ["AgRoEQDe5Q", [0, 5, 437]], ["Ag1IwhCEIQhB2AA8BMCYnQ", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 40, 41, 200, 300, 400]]];
for (const [code, numbers] of V2) {
  assert.deepEqual(decodeWall(code), { numbers }, code);
  assert.equal(encodeWall(numbers), code);
  assert.equal(encodeWall(numbers, {}), code);
  assert.equal(encodeWall(numbers, { [numbers[0] ?? 0]: [], 9999: [1] }), code, "parts of no vendor on the wall add nothing");
}
assert.deepEqual(printsOf({ a: ["API", "Europe / Frankfurt"] }, { a: 7 }), { 7: [42071, 16916] });

const refused = (code: string) => {
  const d = decodeWall(code);
  return !!d.error || d.unknownVersion !== undefined;
};
const partsOf = (n: number) => [...new Set(Array.from({ length: n }, () => Math.floor(rand() * 65536)))].sort((a, b) => a - b);
for (let run = 0; run < 300; run++) {
  const w = run === 0 ? all.toSorted((a, b) => a - b) : pick(1 + Math.floor(rand() * 40));
  const prints: Prints = {};
  for (const n of w) if (rand() < 0.4) prints[n] = partsOf(1 + Math.floor(rand() * 6));
  if (!Object.keys(prints).length || run === 1) prints[w[0]] = partsOf(run === 1 ? 300 : 1); // 300: a two-byte count
  const code = encodeWall(w, prints);
  assert.deepEqual(decodeWall(code), { numbers: w, prints }, `${code} (WALL_SEED=${SEED})`);
  // The same wall is one code, however its vendors and parts were listed.
  const mixed = Object.fromEntries(Object.entries(prints).map(([n, p]) => [n, [...p, p[0]].toSorted(() => rand() - 0.5)]));
  assert.equal(encodeWall(w.toSorted(() => rand() - 0.5), mixed), code);
  for (let i = 0; i < code.length; i++) {
    assert.ok(refused(code.slice(0, i)), `cut ${code} at ${i} (WALL_SEED=${SEED})`);
    for (const c of "AgQ_-z9") if (c !== code[i]) assert.ok(refused(code.slice(0, i) + c + code.slice(i + 1)), `${code} changed at ${i} was accepted (WALL_SEED=${SEED})`);
  }
}

// Written by hand with a check code that matches, so only the reading itself can refuse them.
const seal = (bytes: number[]) => {
  let c = 0;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return Buffer.from([...bytes, c]).toString("base64url");
};
const set = [...Buffer.from(encodeWall([3, 7]), "base64url")].slice(1, -1); // the length and the set
assert.deepEqual(decodeWall(seal([3, ...set, 1, 1, 1, 0xab, 0xcd])), { numbers: [3, 7], prints: { 7: [0xabcd] } });
const HUGE = [0xff, 0xff, 0xff, 0xff, 0x7f];
const hostile: Record<string, number[]> = {
  "no parts at all": [],
  "no vendors": [0],
  "more vendors than the set": [3, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
  "a huge number of vendors": [...HUGE, 0, 1, 0, 1],
  "a vendor past the end of the set": [1, 2, 1, 0, 1],
  "a huge gap": [1, ...HUGE, 1, 0, 1],
  "a huge number of parts": [1, 0, ...HUGE, 0, 1],
  "one part more than there is": [1, 0, 2, 0, 1],
  "a vendor with no parts": [1, 0, 0],
  "parts out of order": [1, 0, 2, 0, 2, 0, 1],
  "a part twice": [1, 0, 2, 0, 1, 0, 1],
  "a count written the long way": [1, 0, 0x81, 0, 0, 1],
  "a count that never ends": [1, 0, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80],
  "bytes left over": [1, 0, 1, 0, 1, 0],
};
for (const [what, tail] of Object.entries(hostile)) assert.ok(decodeWall(seal([3, ...set, ...tail])).error, what);
assert.ok(decodeWall(seal([3, ...HUGE, 0, 1])).error, "a huge set");
// One vendor with an enormous number, in a short code: refused at once, not unpacked into gigabytes. The highest allowed reads.
{
  const bits = new Uint8Array(200_000);
  bits[0] = 0b0111_0000;
  bits[bits.length - 1] = 0b1000_0000;
  const t = performance.now();
  assert.ok(decodeWall(seal([1, ...bits])).error, "an enormous number");
  assert.ok(performance.now() - t < 1000, "refused quickly");
  assert.deepEqual(decodeWall(encodeWall([0xffff])).numbers, [0xffff]);
  assert.ok(decodeWall(encodeWall([0x10000])).error, "one past the highest");
}
// Random bytes after a good set, check code matching: read as a wall that writes back the same, or refused. Never thrown.
for (let i = 0; i < 20_000; i++) {
  const code = seal([3, ...set, ...Array.from({ length: Math.floor(rand() * 12) }, () => Math.floor(rand() * (rand() < 0.5 ? 4 : 256)))]);
  const d = decodeWall(code);
  assert.ok(d.error || encodeWall(d.numbers, d.prints) === code, code);
}

console.log(`wall-link: all checks passed (WALL_SEED=${SEED}). Longest code for 1, 20, 50, 100 and all ${all.length}: ${[1, 20, 50, 100, all.length].map((n) => sizes[n]).join(", ")}`);
