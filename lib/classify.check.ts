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
console.log("splitUpdate: all checks passed");
