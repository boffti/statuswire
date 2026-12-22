// Run: node --experimental-strip-types lib/correlate.check.ts
// The cases below are replayed from the feed service's stored history (D1 `incidents` and `incident_updates`, read
// 20 Dec 2026): titles, newest update text and start times as recorded, trimmed only where long.
import assert from "node:assert/strict";
import { company, CROWD_MIN, crowdLine, crowds, listLine, namesIn, namingIt, ownLine, ownReport, wordsFor, together, togetherLine, upstreamOf, upstreams, upstreamOnWall } from "./correlate.ts";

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

// ---------- many companies naming one provider (crowds) ----------
// Replayed from the feed service's public 30-day history (/v1/vendors/<id>.json, read 22 Dec 2026), with only what was
// public at each moment: an incident counts while it is open, with its title and the updates posted by then.
// [id, name, domain, title, start, end, link, updates naming the provider as [time, text]]
type Rec = [string, string, string, string, string, string, string, [string, string][]?];
const AZURE: Rec[] = [
  ["jfrog", "JFrog", "jfrog.com", "JFrog Cloud Platform Xray Service Disruption", "2026-12-13T18:37Z", "2026-12-14T00:42Z", "https://status.jfrog.io/incidents/hq9w20jmxbtf", [["2026-12-14T00:42Z", "The Xray service disruption affecting JFrog Cloud Platform customers in the Azure US East region has been resolved"]]],
  ["pinecone", "Pinecone", "pinecone.io", "[Pods][eastus-azure] Some write requests may take longer to process than expected", "2026-12-13T19:50Z", "2026-12-14T01:25Z", "https://status.pinecone.io/incidents/8r9x4bfy9yrm"],
  ["datadogeu", "Datadog EU", "datadoghq.eu", "Delayed Azure Resource updates", "2026-12-13T20:00Z", "2026-12-13T22:32Z", "https://status.datadoghq.eu/2077983b-c07b-4eea-bbc7-b30e1d31408f"],
  ["datadog", "Datadog", "datadoghq.com", "Delayed Azure Resource updates", "2026-12-13T20:01Z", "2026-12-13T22:32Z", "https://status.datadoghq.com/2b693a0a-b5ef-4865-ba1e-8d1e019e4dc4"],
  ["anthology", "Anthology", "anthology.com", "Anthology Student – Partial Service Disruption", "2026-12-13T20:25Z", "2026-12-14T08:20Z", "https://status.anthology.com/incidents/nhwmzh8h8vht", [["2026-12-14T08:20Z", "The Azure Storage issue impacting a subset of customers has been resolved"]]],
  ["seismic", "Seismic", "seismic.com", "Potential Impact to Seismic Azure Regions Due to Azure Storage Infrastructure Issues", "2026-12-13T21:06Z", "2026-12-14T15:15Z", "https://status.seismic.com/incidents/26zfbgjl5891"],
  ["mongodb", "MongoDB", "mongodb.com", "MongoDB Atlas: Clusters in Azure may be unavailable", "2026-12-13T21:45Z", "2026-12-14T14:49Z", "https://status.mongodb.com/incidents/n19p01twhchp"],
  ["powerschool", "PowerSchool", "powerschool.com", "SIS Service Disruption – Microsoft Azure Outage", "2026-12-14T00:07Z", "2026-12-14T07:45Z", "https://status.powerschool.com/incidents/9dt3qfn05mfd"],
  ["contentsquare", "Contentsquare", "contentsquare.com", "Azure Storage experiencing issues across multiple regions", "2026-12-14T01:40Z", "2026-12-14T09:09Z", "https://status.contentsquare.com/incidents/qn9ny6qwjcgl"],
];
// The two-company AWS clusters of 10, 15 and 16 Dec: one names AWS, the other only a bare region (or nothing).
const PAIRS: Rec[] = [
  ["grafanacloud", "Grafana Cloud", "grafana.com", "Synthetic Monitoring – checks using secrets failing (AWS US East, VA)", "2026-12-10T11:17Z", "2026-12-10T11:50Z", "https://status.grafana.com/incidents/yf563tv5g5z4"],
  ["turso", "Turso", "turso.tech", "Database writes affected for a subset of databases in eu-west-1", "2026-12-10T11:47Z", "2026-12-10T12:02Z", "https://status.turso.tech/incident/1151694"],
  ["front", "Front", "front.com", "[eu-west-1] [by_company_00009] Significant delays in one EU cell", "2026-12-15T16:30Z", "2026-12-15T17:30Z", "https://www.frontstatus.com/incidents/m04cdffw3kc1"],
  ["grafanacloud", "Grafana Cloud", "grafana.com", "Issues Accessing Grafana prod-eu-west-0", "2026-12-15T17:16Z", "2026-12-15T18:08Z", "https://status.grafana.com/incidents/jr33rrrlc2kr"],
  ["e2b", "E2B", "e2b.dev", "Elevated API errors in US-West-1", "2026-12-16T18:38Z", "2026-12-16T18:39Z", "https://status.e2b.dev/incidents/01M9ZTR5AE8T6PNT1EK605N86X"],
  ["domo", "Domo", "domo.com", "1359024 - Minor Incident - AWS US-East-1 - Data Transformation", "2026-12-16T19:32Z", "2026-12-16T19:33Z", "http://status.domo.com/?date=2026-12-16&incident=1359024"],
];
// What the wall could know at `at`: each open incident, with the updates posted by then (`full`) or its title only.
const at = (recs: Rec[], when: string, full = true) => {
  const t = Date.parse(when);
  return recs
    .filter(([, , , , start, end]) => Date.parse(start) <= t && t < Date.parse(end))
    .map(([id, name, domain, title, start, , link, ups = []]) => ({
      source: { id, name, domain },
      item: { title, summary: "", update: "", link, start: new Date(start), steps: full ? ups.filter(([u]) => Date.parse(u) <= t).map(([, text]) => ({ text })) : [] },
    }));
};
const ids = (when: string, full = true) => crowds(at(AZURE, when, full)).find((c) => c.upstream === "Azure")?.services.map((s) => s.source.id);
// Pinecone, Datadog EU and Datadog are two companies, so nothing at 21:05. Seismic makes three at 21:06.
for (const full of [true, false]) {
  assert.equal(ids("2026-12-13T21:05Z", full), undefined, "two companies is not a crowd");
  assert.deepEqual(ids("2026-12-13T21:06Z", full), ["pinecone", "datadogeu", "datadog", "seismic"]);
  assert.deepEqual(ids("2026-12-13T21:45Z", full), ["pinecone", "datadogeu", "datadog", "seismic", "mongodb"]);
}
const c = crowds(at(AZURE, "2026-12-13T21:45Z"))[0];
assert.equal(c.companies, 4);
assert.equal(c.services[0].words, "[Pods][eastus-azure] Some write requests may take longer to process than expected");
assert.equal(c.services[0].link, "https://status.pinecone.io/incidents/8r9x4bfy9yrm");
// JFrog and Anthology named Azure only as they resolved, when they were no longer open: never counted.
for (const when of ["2026-12-13T21:06Z", "2026-12-13T23:00Z", "2026-12-14T00:41Z", "2026-12-14T00:42Z", "2026-12-14T08:19Z"])
  assert.ok(!crowds(at(AZURE, when)).some((x) => x.services.some((s) => ["jfrog", "anthology"].includes(s.source.id))), when);
// Each pair is at most two companies, and a bare region is not AWS: none of the three ever gives a crowd.
for (const [, , , , start] of PAIRS) for (const off of [0, 30, 60, 90]) assert.deepEqual(crowds(at(PAIRS, new Date(Date.parse(start) + off * 60_000).toISOString())), [], start);
assert.ok(CROWD_MIN >= 3);
// The card lasts while three companies' incidents that started within CROWD_MS of each other are still open: past
// Pinecone's end at 01:25 (PowerSchool started at 00:07), through Contentsquare's start at 01:40 and PowerSchool's end
// at 07:45, until Contentsquare's end at 09:09.
for (const when of ["2026-12-14T01:25Z", "2026-12-14T01:40Z", "2026-12-14T07:45Z", "2026-12-14T09:08Z"])
  for (const full of [true, false]) assert.ok(ids(when, full), when);
for (const when of ["2026-12-14T09:09Z", "2026-12-14T12:00Z", "2026-12-14T15:00Z"]) assert.equal(ids(when), undefined, when);
// Over all 30 days of that history, 13 Dec 21:06 to 14 Dec 09:09 was the only time this gave a card (checked by a
// scan of every vendor's history at every incident start, update and end; the history itself is not kept here).

// A bare region names no provider here, though the on-wall group still reads it as AWS.
assert.deepEqual(namesIn("Errors in us-west-1"), []);
assert.deepEqual(upstreams("Errors in us-west-1"), ["AWS", "AWS us-west-1"]);
assert.deepEqual(namesIn("Amazon S3 errors; Okta logins slow"), ["AWS"], "Okta is not in the catalogue");
// One company per catalogue domain, whatever its suffix.
assert.equal(company({ id: "datadog", name: "Datadog", domain: "datadoghq.com" }), company({ id: "datadogeu", name: "Datadog EU", domain: "datadoghq.eu" }));
assert.equal(company({ id: "bbc", name: "BBC", domain: "bbc.co.uk" }), "bbc");
assert.notEqual(company({ id: "custom:a", name: "A" }), company({ id: "custom:b", name: "A" }));
// The provider itself never counts as naming itself.
assert.deepEqual(crowds([...at(AZURE, "2026-12-13T20:30Z"), { source: { id: "azure", name: "Azure", domain: "azure.microsoft.com" }, item: { title: "Azure Storage issues", summary: "", update: "", start: new Date("2026-12-13T20:30Z"), steps: [] } }]), []);

// The card's words: what was written and who lists whom. Never down, affected, caused, or a judgement.
const lines = [crowdLine(c), ownLine("Azure", false)!, listLine("Azure", 3), listLine("Azure", 1)];
assert.deepEqual(lines, [
  "5 services name Azure in their incidents",
  "Azure's status page shows no open incident.",
  "3 of your services list Azure as a provider.",
  "1 of your services lists Azure as a provider.",
]);
assert.equal(ownLine("Azure", undefined), undefined, "nothing said when the wall cannot tell");
assert.equal(ownLine("Azure", true), undefined, "nothing said about the provider's own incident; its own card shows it");
// The provider's line comes only from a current read: the wall's own when it succeeded last time, else the snapshot.
const quiet = { items: [{ state: "ok" }] }, busy = { items: [{ state: "incident" }] };
assert.equal(ownReport({ feed: quiet }, true, busy), false, "on the wall: its own read wins");
assert.equal(ownReport({ feed: quiet, stale: true }, true, quiet), undefined, "an older read kept offline says nothing");
assert.equal(ownReport({ error: "Failed" }, true, quiet), undefined, "a failed read says nothing, even with a snapshot");
assert.equal(ownReport(undefined, true, quiet), undefined, "not read yet");
assert.equal(ownReport(undefined, false, quiet), false, "off the wall: the snapshot");
assert.equal(ownReport(undefined, false, busy), true);
assert.equal(ownReport(undefined, false, undefined), undefined, "no snapshot entry");
assert.equal(ownReport({ feed: { items: [{ state: "incident", upcoming: true }] } }, true, undefined), false, "planned is not open");
// A long quote is cut around the provider's name, so it always holds it.
const long = (lead: number) => ({ title: "Elevated errors", summary: "", update: `${"x ".repeat(lead)}we traced it to Azure Storage in East US.${" y".repeat(150)}`, start: new Date(0), steps: [] });
for (const lead of [0, 40, 120, 400]) {
  const w = wordsFor(long(lead), "Azure");
  assert.match(w, /Azure/, `lead ${lead}`);
  assert.ok(w.length <= 202, `lead ${lead}: ${w.length}`);
}
assert.equal(wordsFor({ title: "Azure Storage issues", summary: "", update: "", start: new Date(0), steps: [] }, "Azure"), "Azure Storage issues");
for (const l of lines) assert.doesNotMatch(l, /\bdown\b|outage|affected|caus|has an incident|having|likely|probably|looks like|fault|broken|fine|working/i, l);

console.log("correlate: all checks passed");
