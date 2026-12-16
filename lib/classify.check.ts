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
})!;
assert.deepEqual(h.parts.map((p) => p.name), ["API", "Regions"]);
assert.deepEqual(h.bad, [{ name: "Regions", status: "partial outage", hit: 1, of: 2 }]);
assert.deepEqual([h.total, h.affected, h.maint], [3, 1, 1]); // API, Ashburn, Paris
assert.equal(parseHealth({ page: {} }), null);
console.log("health: all checks passed");
