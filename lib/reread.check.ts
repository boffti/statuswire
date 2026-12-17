// Run: node --experimental-strip-types lib/reread.check.ts
import assert from "node:assert/strict";
import { entryKey, keptReads, toReread } from "./reread.ts";
import { seeds } from "./live.ts";

const ok = { state: "ok", last: { title: "Old", link: "", kind: "incident", phase: "Resolved", at: "2026-12-01T00:00:00Z" } };
const down = { state: "incident", open: [{ title: "API errors", link: "", kind: "incident", phase: "Investigating", at: "2026-12-16T10:00:00Z" }] };
const later = { ...down, open: [{ ...down.open[0], phase: "Identified", at: "2026-12-16T10:20:00Z" }] };

// First load: nothing read yet, so every service is read.
assert.deepEqual(toReread(["a", "b"], { a: ok, b: down }, {}), ["a", "b"]);
// Nothing changed: nothing is read.
const read = { a: entryKey(ok), b: entryKey(down) };
assert.deepEqual(toReread(["a", "b"], { a: ok, b: down }, read), []);
// Only the service whose entry moved on is read; a new update on an open incident counts.
assert.deepEqual(toReread(["a", "b"], { a: ok, b: later }, read), ["b"]);
assert.deepEqual(toReread(["a", "b"], { a: down, b: down }, read), ["a"]);
// A service put on the wall later is read once; one the snapshot no longer lists is read again (it says "Not read").
assert.deepEqual(toReread(["c", "a"], { a: ok, c: ok }, read), ["c"]);
assert.deepEqual(toReread(["a"], {}, read), ["a"]);
assert.deepEqual(toReread(["a"], {}, { a: entryKey(undefined) }), []);

// The wall keys on its seeds (Feeds with Dates, rebuilt from every fresh current.json), not on the raw entry.
const now = Date.parse("2026-12-16T10:30:00Z");
const snap = (v: object) => ({ v: 1, at: "2026-12-16T10:29:00Z", vendors: { x: v, y: ok } });
const kept = { x: entryKey(seeds(snap(down) as never, now).x) };
assert.deepEqual(toReread(["x"], seeds(snap(down) as never, now), kept), []); // same entry, new snapshot: no read
assert.deepEqual(toReread(["x"], seeds(snap(later) as never, now), kept), ["x"]); // the open incident moved on
assert.deepEqual(toReread(["x"], seeds({ ...snap(down), at: "2026-12-16T10:00:00Z" } as never, now), kept), ["x"]); // stale snapshot: no seed
console.log("reread: all checks passed");

// The landing page: the wall and "Open right now" share one read per service per entry; a failed read is made again.
{
  let calls = 0;
  const read = (ok: boolean) => () => (calls++, Promise.resolve({ error: !ok }));
  const get = keptReads<{ error: boolean }>((r) => r.error);
  const a = get("x", down, read(true));
  const b = get("x", structuredClone(down), read(true)); // the next minute's snapshot, same entry; or a second section
  assert.equal(calls, 1);
  assert.equal(b.p, a.p);
  assert.deepEqual([a.fresh, b.fresh], [true, false]);
  await a.p;
  get("x", down, read(true));
  assert.equal(calls, 1); // still kept once settled
  get("x", later, read(false));
  assert.equal(calls, 2); // entry changed
  await new Promise((r) => setTimeout(r));
  get("x", later, read(true));
  assert.equal(calls, 3); // last read failed, so read again
  get("y", ok, read(true));
  assert.equal(calls, 4); // another service is its own read
}
console.log("kept reads: all checks passed");
