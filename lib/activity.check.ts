// Run: node --experimental-strip-types --no-warnings lib/activity.check.ts
// The activity log: open, upcoming and past land in the right group and order, and each filter narrows it.
import assert from "node:assert/strict";
import { activity, ALL, byDay, span, view } from "./activity.ts";
import type { Source } from "./feeds.ts";
import type { Item } from "./parse.ts";

const now = Date.parse("2026-12-19T12:00:00Z");
const h = (n: number) => new Date(now + n * 3_600_000);
const src = (id: string): Source => ({ id, name: id, url: `https://${id}.example/feed`, page: `https://${id}.example`, category: "Test" });
const item = (title: string, o: Partial<Item>): Item => ({ title, link: `https://x.example/${title}`, date: h(0), summary: "", update: "", phase: "", state: "ok", kind: "incident", upcoming: false, start: h(0), steps: [], ...o });

const a = src("a");
const b = src("b");
const feeds = {
  a: [
    item("a-open", { state: "incident", start: h(-1), date: h(-1) }),
    item("a-past-2h", { start: h(-3), end: h(-2), date: h(-2) }),
    item("a-past-3d", { start: h(-73), end: h(-72), date: h(-72) }),
    item("a-old", { start: h(-24 * 40), end: h(-24 * 40), date: h(-24 * 40) }),
  ],
  b: [
    item("b-maint-now", { state: "maintenance", kind: "maintenance", start: h(-2), date: h(-2) }),
    item("b-later", { kind: "maintenance", upcoming: true, start: h(-5), date: h(48) }),
    item("b-soon", { kind: "maintenance", upcoming: true, start: h(-1), date: h(5) }),
    item("b-past-maint", { kind: "maintenance", start: h(-30), end: h(-29), date: h(-29) }),
    item("b-notice", { kind: "notice", start: h(-10), end: h(-9), date: h(-9) }),
  ],
};
const titles = (l: { item: Item }[]) => l.map((e) => e.item.title);

// Everything: open newest first, upcoming soonest first, past newest first and only within 30 days.
let log = activity([a, b], feeds, ALL, now);
assert.deepEqual(titles(log.open), ["a-open", "b-maint-now"]);
assert.deepEqual(titles(log.upcoming), ["b-soon", "b-later"]);
assert.deepEqual(titles(log.past), ["a-past-2h", "b-notice", "b-past-maint", "a-past-3d"]);

// One service.
log = activity([a, b], feeds, { ...ALL, vendor: "b" }, now);
assert.deepEqual([...titles(log.open), ...titles(log.upcoming), ...titles(log.past)], ["b-maint-now", "b-soon", "b-later", "b-notice", "b-past-maint"]);

// Incidents only: a notice counts as an incident; maintenance, planned or under way, does not.
log = activity([a, b], feeds, { ...ALL, kind: "incident" }, now);
assert.deepEqual(titles(log.open), ["a-open"]);
assert.deepEqual(titles(log.upcoming), []);
assert.deepEqual(titles(log.past), ["a-past-2h", "b-notice", "a-past-3d"]);

// Maintenance only.
log = activity([a, b], feeds, { ...ALL, kind: "maintenance" }, now);
assert.deepEqual([...titles(log.open), ...titles(log.upcoming), ...titles(log.past)], ["b-maint-now", "b-soon", "b-later", "b-past-maint"]);

// The date range narrows Past only; open and upcoming stay.
log = activity([a, b], feeds, { ...ALL, days: 1 }, now);
assert.deepEqual(titles(log.past), ["a-past-2h", "b-notice"]);
assert.equal(log.open.length, 2);
assert.equal(log.upcoming.length, 2);

// A service on the wall with nothing read, and a service not on the wall, add nothing.
log = activity([a, src("c")], { ...feeds, z: [item("z", {})] }, ALL, now);
assert.ok(!titles(log.past).includes("z"));


// Lanes: open incidents run to now, resolved ones to their end, planned work from when it is due.
log = activity([a, b], feeds, ALL, now);
const sp = (t: string) => { const e = [...log.open, ...log.upcoming, ...log.past].find((x) => x.item.title === t)!; return span(e.item, now); };
assert.deepEqual(sp("a-open"), { from: h(-1).getTime(), to: now });
assert.deepEqual(sp("a-past-2h"), { from: h(-3).getTime(), to: h(-2).getTime() });
assert.deepEqual(sp("b-soon"), { from: h(5).getTime(), to: h(7).getTime() });
// The range reaches the latest planned work, but never past a quarter of the period; with none, now sits at the edge.
const v30 = view(30, log.upcoming, now);
assert.equal(v30.from, now - 30 * 24 * 3_600_000);
assert.ok(v30.to >= h(50).getTime() && v30.to <= now + 7.5 * 24 * 3_600_000);
assert.ok(view(1, log.upcoming, now).to <= now + 6 * 3_600_000);
assert.ok(view(30, [], now).to - now < 24 * 3_600_000);
// Past grouped by day, newest day first.
assert.deepEqual(byDay(log.past).map(([, es]) => titles(es)), [["a-past-2h", "b-notice"], ["b-past-maint"], ["a-past-3d"]]);
console.log("activity: ok");
