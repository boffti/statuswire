// Run: node --experimental-strip-types --no-warnings components/analytics.check.ts
// The page-view counters appear only when their build-time variable is set and well formed. With neither, nothing at all.
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Analytics } from "./analytics.ts";

delete process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;
delete process.env.NEXT_PUBLIC_GOATCOUNTER_URL;
const html = (props: { cfToken?: string; goatcounterUrl?: string } = {}) => renderToStaticMarkup(h(Analytics, props));
const CF = "static.cloudflareinsights.com/beacon.min.js";
const GC = "gc.zgo.at/count.js";

// Neither variable: not a byte.
assert.equal(html(), "");
assert.equal(html({ cfToken: "", goatcounterUrl: "" }), "");

// The variables are read when no props are given.
process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN = "testtoken123";
assert.ok(html().includes(`data-cf-beacon="{&quot;token&quot;:&quot;testtoken123&quot;}"`), html());
assert.ok(!html().includes(GC));
delete process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

// Cloudflare alone, with its token passed through.
const cf = html({ cfToken: "abc123" });
assert.ok(cf.includes(`<script type="module" src="https://${CF}" data-cf-beacon="{&quot;token&quot;:&quot;abc123&quot;}">`), cf);
assert.ok(!cf.includes(GC));

// GoatCounter alone, with its endpoint passed through.
const gc = html({ goatcounterUrl: "https://example.goatcounter.com/count" });
assert.ok(gc.includes(`src="https://${GC}"`) && gc.includes(`data-goatcounter="https://example.goatcounter.com/count"`), gc);
// The tab title can name a service on the wall, so GoatCounter is told to send it empty.
assert.ok(gc.includes(`data-goatcounter-settings="{&quot;title&quot;:&quot;&quot;}"`), gc);
assert.ok(!gc.includes(CF));

// Both at once.
const both = html({ cfToken: "abc123", goatcounterUrl: "https://example.goatcounter.com/count" });
assert.ok(both.includes(CF) && both.includes(GC), both);

// Anything that is not a plain https address, or a token with odd characters, renders nothing.
for (const goatcounterUrl of ["http://example.goatcounter.com/count", "javascript:alert(1)", "//example.goatcounter.com/count", "example.goatcounter.com/count", "https://user:pw@example.goatcounter.com/count", "not a url"])
  assert.equal(html({ goatcounterUrl }), "", goatcounterUrl);
for (const cfToken of ['abc"}', "abc 123", "<x>"]) assert.equal(html({ cfToken }), "", cfToken);

console.log("analytics: all checks passed");
