// Run: node --experimental-strip-types lib/feed-health.check.ts
import assert from "node:assert/strict";
import { type Health, type Row, sortRows, stopped, untried } from "./feed-health.ts";

const r = (id: string, o: Partial<Row>): Row => ({ id, name: id.toUpperCase(), status: "working", ...o });
const rows = [
  r("a", { readable: 1 }),
  r("b", { status: "stale", never_read: true }),
  r("c", { status: "failing", failing_since: "2026-12-19T10:00:00Z", readable: 0.9, last_failure: { at: "2026-12-19T10:00:00Z", reason: "x" } }),
  r("d", { readable: 0.5, last_failure: { at: "2026-12-12T10:00:00Z", reason: "y" } }),
  r("e", { status: "stale", failing_since: "2026-12-18T10:00:00Z", readable: 0.2 }),
];
const ids = (l: Row[]) => l.map((x) => x.id).join("");
assert.equal(ids(sortRows(rows, "status", 1)), "ebcda"); // worst first; within a status the least readable first, a blank last
assert.equal(ids(sortRows(rows, "readable", 1)), "edcab"); // never read: no share, so last either way
assert.equal(ids(sortRows(rows, "readable", -1)), "acdeb");
assert.equal(ids(sortRows(rows, "failure", -1)), "cdabe"); // newest failure first, none last
assert.equal(ids(sortRows(rows, "name", -1)), "edcba");
const h = (published?: string): Health => ({ v: 1, at: "", days: 7, published, totals: { working: 0, failing: 0, stale: 0 }, vendors: {} });
const now = Date.parse("2026-12-19T12:00:00Z");
assert.deepEqual([stopped(h("2026-12-19T11:58:00Z"), now), stopped(h("2026-12-19T11:30:00Z"), now), stopped(h(), now)], [false, true, true]);
// Never tried, tried and never read, and read before: only the first is waiting for its first read.
assert.deepEqual([rows[1], { status: "stale", never_read: true, last_failure: { at: "2026-12-19T10:00:00Z", reason: "x" } } as const, rows[4]].map(untried), [true, false, false]);
console.log("feed-health: all checks passed");
