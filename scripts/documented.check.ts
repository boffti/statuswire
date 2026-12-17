// Run: node --experimental-strip-types --no-warnings scripts/documented.check.ts
// The robots.txt exception stays narrow: only what the vendor itself documents or links for machine reading.
import assert from "node:assert/strict";
import { vendorDocumented } from "./documented.mjs";

const sp = { origin: "https://status.example.com", html: '<footer><a href="https://www.atlassian.com/software/statuspage?utm_source=inapp">Powered by Atlassian Statuspage</a></footer>' };
const id = "5b36dc6502d06804c08349f7";
const sio = {
  origin: "https://status.example.org",
  html: `<link href="https://cdn.status.io/public/statuspage/css/statuspage-100.css"><a href="https://status.example.org/pages/${id}/rss">RSS</a>`,
};
const plain = { origin: "https://status.example.net", html: "<html><body>Our status</body></html>" };

// Statuspage: the documented /api/v2 JSON, on a Statuspage page.
assert.equal(vendorDocumented("https://status.example.com/api/v2/summary.json", sp), true);
assert.equal(vendorDocumented("https://status.example.com/api/v2/incidents.json", sp), true);
assert.equal(vendorDocumented("https://status.example.com/api/v2/scheduled-maintenances/x.json", sp), false);
assert.equal(vendorDocumented("https://status.example.com/api/v1/summary.json", sp), false);
assert.equal(vendorDocumented("https://status.example.com/api/v2/summary.json?x=1", sp), false);
assert.equal(vendorDocumented("https://status.example.com/embed/frame", sp), false);
// Another host, or a page that is not Statuspage (a status.io page has "statuspage" in its stylesheet paths).
assert.equal(vendorDocumented("https://other.example.com/api/v2/summary.json", sp), false);
assert.equal(vendorDocumented("https://status.example.org/api/v2/summary.json", sio), false);
assert.equal(vendorDocumented("https://status.example.net/api/v2/summary.json", plain), false);

// status.io: the feed the page itself links, and nothing else under /pages/.
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}/rss`, sio), true);
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}/atom`, sio), false);
assert.equal(vendorDocumented(`https://status.example.org/pages/${"0".repeat(24)}/rss`, sio), false);
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}`, sio), false);
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}/rss`, plain), false);
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}/rss`, { ...sio, html: `<p>/pages/${id}/rss</p>` }), false);
// A link to another host's feed does not count.
assert.equal(vendorDocumented(`https://status.example.org/pages/${id}/rss`, { origin: "https://evil.example", html: sio.html }), false);
// No page read, no exception.
assert.equal(vendorDocumented("https://status.example.com/api/v2/summary.json", undefined), false);
assert.equal(vendorDocumented("not a url", sp), false);

console.log("robots.txt exception: all checks passed");
