// Run: node --experimental-strip-types lib/classify.check.ts
import assert from "node:assert/strict";
import { classify } from "./parse.ts";

assert.equal(classify("Incident with Webhooks", "Dec 13, 21:00 UTC Resolved - On December 13 ..."), "ok");
assert.equal(classify("Errors sending notifications", "Dec 15, 19:30 UTC Investigating - We are looking into it"), "incident");
assert.equal(classify("Some plugins may not load", "Status: Identified We are aware of an issue"), "incident");
assert.equal(classify("RESOLVED: Multiple services degraded", "Incident began at ..."), "ok");
assert.equal(classify("IAD (Ashburn) on 2027-01-26", "Dec 4, 10:11 UTC Scheduled - We will be performing scheduled maintenance"), "scheduled");
assert.equal(classify("Database upgrade", "In progress - Maintenance is under way"), "maintenance");
assert.equal(classify("Notice: rollout", "Our phased rollout continues."), "ok");
console.log("classify: all checks passed");

import { splitUpdate } from "./parse.ts";
assert.deepEqual(
  splitUpdate("Dec 13 , 21:00 UTC Resolved - Webhooks are fine now. Dec 13 , 19:47 UTC Update - We failed over."),
  { phase: "Resolved", update: "Webhooks are fine now." },
);
assert.deepEqual(
  splitUpdate("Status: Identified We are aware of an issue. Affected components Plugins (Degraded performance)"),
  { phase: "Identified", update: "We are aware of an issue." },
);
assert.deepEqual(splitUpdate("Dec 15 , 10:26 PST Identified - Root cause found. Dec 15 , 09:00 PST Investigating - Looking."), { phase: "Identified", update: "Root cause found." });
console.log("splitUpdate: all checks passed");

import { steps, googleSpan } from "./parse.ts";
const s = steps(
  "Dec 13 , 21:00 UTC Resolved - Fine. Dec 13 , 19:47 UTC Update - Failed over. Dec 13 , 18:01 UTC Investigating - Looking.",
  new Date("2026-12-13T21:05:00Z"),
);
assert.deepEqual(s.map((x) => [x.phase, x.at.toISOString()]), [
  ["Investigating", "2026-12-13T18:01:00.000Z"],
  ["Update", "2026-12-13T19:47:00.000Z"],
  ["Resolved", "2026-12-13T21:00:00.000Z"],
]);
// December stamps on a January post belong to the previous year
assert.equal(steps("Dec 31 , 23:50 UTC Investigating - x", new Date("2027-01-01T01:00:00Z"))[0].at.toISOString(), "2026-12-31T23:50:00.000Z");
// Local-time stamps become real instants. Apify stamps in CET: 16:04 CET is 15:04 UTC.
const cet = steps("Dec 9, 20:51 CET Resolved - done Dec 9, 16:04 CET Identified - x", new Date("2026-12-09T19:51:11Z"));
assert.deepEqual(cet.map((x) => x.at.toISOString()), ["2026-12-09T15:04:00.000Z", "2026-12-09T19:51:00.000Z"]);
// An abbreviation with two meanings is settled by the item's own date: here CST is China (+8), not US Central.
const cst = steps("Mar 3, 18:30 CST Resolved - done Mar 3, 17:00 CST Investigating - x", new Date("2026-03-03T10:30:40Z"));
assert.deepEqual(cst.map((x) => x.at.toISOString()), ["2026-03-03T09:00:00.000Z", "2026-03-03T10:30:00.000Z"]);
// ...and when the date can't settle it, no times are claimed.
assert.deepEqual(steps("Mar 3, 18:30 CST Resolved - done", new Date("2026-03-05T11:07:00Z")), []);

const g = googleSpan("Incident began at 2026-10-19 23:00 and ended at 2026-10-20 05:08 (all times are US/Pacific )")!;
assert.equal(g.start.toISOString(), "2026-10-20T06:00:00.000Z"); // PDT, UTC-7
assert.equal(g.end!.toISOString(), "2026-10-20T12:08:00.000Z");
console.log("steps + googleSpan: all checks passed");

import { healthUrl, parseHealth } from "./health.ts";
assert.equal(healthUrl("https://www.githubstatus.com/history.rss"), "https://www.githubstatus.com/api/v2/summary.json");
assert.equal(healthUrl("https://slack-status.com/feed/rss"), null); // not a Statuspage feed
const h = parseHealth({
  components: [
    { id: "g1", name: "Regions", status: "partial_outage", position: 2, group: true },
    { name: "Ashburn", status: "partial_outage", position: 1, group_id: "g1" }, // child: folded into its group
    { name: "Paris", status: "under_maintenance", position: 2, group_id: "g1" },
    { name: "API", status: "operational", position: 1 },
    { name: "Visit example.com for more information", status: "operational", position: 3 },
  ],
  incidents: [{ id: "inc1", components: [{ name: "Ashburn", group_id: "g1" }] }],
  scheduled_maintenances: [{ id: "mnt1", components: [{ name: "Paris", group_id: "g1" }] }, { id: "mnt2", components: [] }],
})!;
assert.deepEqual(h.parts.map((p) => p.name), ["API", "Regions"]);
assert.deepEqual(h.bad, [{ name: "Regions", status: "partial outage", hit: 1, of: 2, kids: [{ name: "Ashburn", status: "partial outage" }, { name: "Paris", status: "maintenance" }] }]);
assert.deepEqual([h.total, h.affected, h.maint], [3, 1, 1]); // API, Ashburn, Paris
assert.equal(parseHealth({ page: {} }), null);
console.log("health: all checks passed");

import { tilesThatFit, verdict } from "./wall.ts";
assert.equal(verdict({ total: 6, down: [], maint: [], unread: 0 }), "All 6 clear. If something is broken, it is probably on your side");
assert.equal(verdict({ total: 6, down: [{ name: "OpenAI", for: "2h 5m" }], maint: ["Cloudflare"], unread: 0 }), "Likely them: OpenAI has an open incident, 2h 5m so far");
assert.equal(verdict({ total: 9, down: [{ name: "A" }, { name: "B" }, { name: "C" }], maint: [], unread: 0 }), "Likely them: A, B and 1 more have open incidents");
assert.equal(verdict({ total: 6, down: [], maint: ["Cloudflare"], unread: 0 }), "No incidents. Cloudflare has planned maintenance under way");
// Never green when blind.
assert.equal(verdict({ total: 6, down: [], maint: [], unread: 2 }), "4 of 6 clear, 2 could not be read");
assert.equal(tilesThatFit(6, 1100, 760), 6); // a short list keeps every tile
assert.equal(tilesThatFit(6, 0, 0), 6); // not measured yet
const t = tilesThatFit(40, 1100, 760);
assert.ok(t > 0 && t < 40, "a long list keeps some tiles and turns the rest into chips");
assert.ok(Math.floor(1100 / 260) * Math.floor((760 - Math.ceil((40 - t) / 6) * 36) / 170) >= t, "the kept tiles still fit above the chips");
console.log("wall: all checks passed");

import { incidentChanges } from "./wall.ts";
const before = new Map([["a|x", "ax"], ["b|y", "by"], ["c|z", "cz"]]);
const after = new Map([["a|x", "ax"], ["d|w", "dw"]]);
// b's feed was read and its incident is gone: resolved. c's feed failed: say nothing.
assert.deepEqual(incidentChanges(before, after, new Set(["a", "b", "d"])), { opened: ["dw"], resolved: ["by"] });
console.log("incidentChanges: all checks passed");

import { offPin, pinHealth } from "./health.ts";
// Pinning Paris only: the Ashburn outage no longer counts, the Paris maintenance does.
const paris = pinHealth(h, ["Regions / Paris"]);
assert.deepEqual([paris.total, paris.affected, paris.maint], [1, 0, 1]);
assert.deepEqual(paris.parts.map((p) => [p.name, p.status, p.hit, p.of]), [["Regions", "maintenance", 0, 1]]);
assert.equal(pinHealth(h, []), h); // no pins: untouched
assert.equal(pinHealth(h, ["Renamed part"]), h); // stale pins: full picture, not an empty one
assert.equal(offPin(h, ["Regions / Paris"], "https://x.test/incidents/inc1"), true); // Ashburn only
assert.equal(offPin(h, ["Regions / Paris"], "https://x.test/incidents/mnt1"), false);
assert.equal(offPin(h, ["Regions"], "https://x.test/incidents/inc1"), false); // whole group pinned
assert.equal(offPin(h, ["API"], "https://x.test/incidents/mnt2"), false); // vendor listed no parts: can't judge, keep
assert.equal(offPin(h, ["API"], "https://x.test/incidents/unknown"), false);
assert.equal(offPin(h, ["Renamed part"], "https://x.test/incidents/inc1"), false); // stale pins hide nothing
console.log("pins: all checks passed");

import { resolveTimes } from "./health.ts";
const at = (h: number) => new Date(Date.UTC(2026, 0, 1) + h * 3_600_000).toISOString();
assert.deepEqual(
  resolveTimes({
    incidents: [
      { started_at: at(0), resolved_at: at(2) },
      { created_at: at(0), resolved_at: at(5) }, // no started_at: fall back to created_at
      { started_at: at(0), resolved_at: at(200) }, // the week-long outlier must not set the figure
      { started_at: at(0) }, // still open
      { started_at: at(3), resolved_at: at(3) }, // posted already resolved
      { started_at: at(4), resolved_at: at(1) }, // back-dated
    ],
  }),
  { usual: 5 * 3_600_000, n: 3 },
);
assert.equal(resolveTimes({ incidents: [{ started_at: at(0), resolved_at: at(2) }] }), undefined); // too few to call it usual
assert.equal(resolveTimes({}), undefined);
console.log("resolveTimes: all checks passed");
