// Run: node --experimental-strip-types lib/correlate.check.ts
// The cases below are replayed from the feed service's stored history (D1 `incidents` and `incident_updates`, read
// 20 Dec 2026): titles, newest update text and start times as recorded, trimmed only where long.
import assert from "node:assert/strict";
import { namingIt, together, togetherLine, upstreamOf, upstreams, upstreamOnWall } from "./correlate.ts";

const ev = (id: string, name: string, title: string, at: number, update = "") => ({
  source: { id, name },
  item: { title, summary: update, update, start: new Date(at), steps: [] },
});

// 18 Nov 2025, the Cloudflare outage, as five services on one wall recorded it.
const cloudflare = [
  ev("feedly", "Feedly", "Connectivity issues", 1763465400000, "We are affected by Cloudflare connectivity issues. We are monitoring the situation."),
  ev("stytch", "Stytch", "Elevated error rate in API", 1763465400000),
  ev("budibase", "Budibase", "Budibase Cloud and Account Portal services unavailable due to global Cloudflare outage", 1763466480000, "More details available on Cloudflare's status page: https://www.cloudflarestatus.com"),
  ev("percy", "Percy", "We are experiencing Percy build failures due to ongoing Cloudflare outage", 1763466900000),
  ev("directus", "Directus", "Cloudflare outage", 1763467200000, "A global Cloudflare outage is causing our cloud dashboard and the majority of projects to be unavailable"),
];
const t = together(cloudflare)!;
assert.ok(t, "the Cloudflare outage gives the hint");
assert.equal(t.upstream, "Cloudflare");
assert.deepEqual(t.services.map((s) => s.name), ["Feedly", "Budibase", "Percy", "Directus"], "Stytch opened in the same minute but names nothing: not in it");
assert.equal(togetherLine(t), "4 of your services name Cloudflare in incidents that started within 30 minutes of each other");

// 15 Dec 2026: OpenAI and Zoom opened incidents 11 minutes apart, each about its own product. No hint.
const unrelated = [
  ev("openai", "OpenAI", "Elevated error rates for GPT-5.4 Scale Tier API requests in the US region", 1797286191000, "Customers using GPT-5.4 Scale Tier with US data residency experienced elevated rates of HTTP 503 (Service Unavailable) errors on API requests."),
  ev("zoom", "Zoom", "Service Degradation Affecting a subset of users with ZVA", 1797286860000, "This incident has been resolved and the affected services have been restored."),
];
assert.equal(together(unrelated), undefined);

// 20 Aug 2026: one service (MemCachier) opened four incidents naming AWS us-east-1. One service is not a group.
const one = [21, 31, 53, 11].map((c, i) => ev("memcachier", "MemCachier", `Instability in Amazon US-East-1 Cluster ${c}`, 1787198759000 + i * 1000));
assert.equal(together(one), undefined);

// Two services naming the same upstream, but hours apart: not together.
assert.equal(together([ev("a", "A", "Cloudflare outage", 0), ev("b", "B", "Cloudflare outage", 3 * 3_600_000)]), undefined);

// The most exact name wins a tie; a service naming nothing, opened in between, stays out and does not stretch the minutes.
const region = together([ev("c", "C", "Slow builds", -2 * 60_000), ev("a", "A", "Errors in AWS us-east-1", 0), ev("b", "B", "Degraded due to us-east-1", 5 * 60_000)])!;
assert.deepEqual(region.services.map((s) => s.name), ["A", "B"]);
assert.equal(togetherLine(region), "2 of your services name AWS us-east-1 in incidents that started within 5 minutes of each other");
assert.equal(togetherLine(together([ev("a", "A", "Fastly errors", 0), ev("b", "B", "Fastly errors", 0)])!), "2 of your services name Fastly in incidents that started within a minute of each other");
// One naming service plus unnamed ones in the same hour is not a group.
assert.equal(together([ev("a", "A", "Cloudflare outage", 0), ev("b", "B", "Login errors", 60_000), ev("c", "C", "Slow builds", 120_000)]), undefined);

assert.deepEqual(upstreams("Celigo: Amazon SQS outage in us-east-1"), ["AWS", "AWS us-east-1"]);
assert.deepEqual(upstreams("Builds are failing to start on GCP cloud"), ["Google Cloud"]);
assert.deepEqual(upstreams("CF 2.0 Upstream Service Provider issues"), [], "no provider named, nothing guessed");

// Whether the upstream is itself on the wall: its catalogue vendor, or a pasted feed of the same name.
const cf = { id: "cloudflare", name: "Cloudflare" }, pasted = { id: "custom:http://x/cf.rss", name: "cloudflare" }, gh = { id: "github", name: "GitHub" };
assert.equal(upstreamOnWall("Cloudflare", [gh, cf]), cf);
assert.equal(upstreamOnWall("Cloudflare", [gh, pasted]), pasted);
assert.equal(upstreamOnWall("AWS us-east-1", [gh, { id: "aws", name: "AWS" }])?.id, "aws");
assert.equal(upstreamOnWall("Cloudflare", [gh]), undefined);

// The provider's own card: everyone else naming it, wall first, once each, not the provider itself.
assert.equal(upstreamOf({ id: "cloudflare", name: "Cloudflare" }), "Cloudflare");
assert.equal(upstreamOf({ id: "custom:x", name: "Cloudflare" }), "Cloudflare");
assert.equal(upstreamOf({ id: "github", name: "GitHub" }), undefined);
const pool = [ev("cloudflare", "Cloudflare", "Cloudflare network issues", 0), ...cloudflare, ev("feedly", "Feedly", "Cloudflare again", 0), ev("zoom", "Zoom", "Login errors", 0)];
assert.deepEqual(namingIt("Cloudflare", pool, "cloudflare").map((s) => s.name), ["Feedly", "Budibase", "Percy", "Directus"]);
assert.deepEqual(namingIt("AWS", [ev("m", "MemCachier", "Instability in Amazon US-East-1 Cluster 21", 0)], "aws").map((s) => s.name), ["MemCachier"]);

// Like the verdict, it reports and never judges: no cause, no fault, no all-clear.
for (const x of [t, region]) assert.doesNotMatch(togetherLine(x), /likely|probably|looks like|cause|your side|them|clear|fine|working|broken/i);

console.log("correlate: all checks passed");
