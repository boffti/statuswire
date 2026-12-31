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

import { tilesThatFit, verdict, inSlots, fullFirst } from "./wall.ts";
assert.equal(verdict({ total: 6, down: [], maint: [], unread: 0 }), "No reported incidents across 6 services");
assert.equal(verdict({ total: 6, down: [{ name: "OpenAI", for: "2h 5m" }], maint: ["Cloudflare"], unread: 0 }), "OpenAI is reporting an incident, open 2h 5m");
assert.equal(verdict({ total: 9, down: [{ name: "A" }, { name: "B" }, { name: "C" }], maint: [], unread: 0 }), "A, B and 1 more are reporting incidents");
assert.equal(verdict({ total: 6, down: [], maint: ["Cloudflare"], unread: 0 }), "No reported incidents. Cloudflare reports planned maintenance under way");
// Never green when blind.
assert.equal(verdict({ total: 6, down: [], maint: [], unread: 2 }), "4 reporting normal status · 2 could not be read");
assert.equal(verdict({ total: 6, down: [{ name: "GitHub" }], maint: [], unread: 1 }), "GitHub is reporting an incident · 1 could not be read");
assert.equal(verdict({ total: 1, down: [], maint: [], unread: 0 }), "No reported incidents across 1 service");
// It reports what vendors say; it never says whose fault a problem is, or that things are fine.
for (const v of [
  { total: 6, down: [], maint: [], unread: 0 }, { total: 6, down: [{ name: "A", for: "1h" }], maint: ["B"], unread: 1 },
  { total: 6, down: [{ name: "A" }, { name: "B" }], maint: [], unread: 0 }, { total: 6, down: [], maint: ["B"], unread: 2 }, { total: 6, down: [], maint: [], unread: 6 },
]) assert.doesNotMatch(verdict(v), /likely|probably|your side|them|clear|fine|working|broken/i);
// The same holds for the line about services reporting incidents together (lib/correlate.ts): facts, never a cause.
import { togetherLine } from "./correlate.ts";
for (const n of [2, 4]) for (const minutes of [1, 12])
  assert.doesNotMatch(togetherLine({ count: n, minutes, upstream: "AWS us-east-1", services: [] }), /likely|probably|looks like|cause|your side|them|clear|fine|working|broken/i);
assert.equal(tilesThatFit(6, 1100, 760), 6); // a short list keeps every tile
assert.equal(tilesThatFit(6, 0, 0), 6); // not measured yet
const t = tilesThatFit(40, 1100, 760);
assert.ok(t > 0 && t < 40, "a long list keeps some tiles and turns the rest into chips");
assert.ok(Math.floor(1100 / 260) * Math.floor((760 - Math.ceil((40 - t) / 6) * 36) / 170) >= t, "the kept tiles still fit above the chips");
// Wall mode keeps the desktop layout only where nothing is cut off; elsewhere the phone layout takes over.
import { desktopFits } from "./wall.ts";
assert.equal(desktopFits(1280, 720, 24, 0), true); // the base size, and every screen it scales up to
assert.equal(desktopFits(1280, 720, 60, 1), true);
assert.equal(desktopFits(900, 600, 9, 0), false); // narrower than the desktop layout: it would stack and scroll
assert.equal(desktopFits(1280, 400, 60, 1), false); // too short for an incident card above the chips
assert.equal(desktopFits(1024, 768, 60, 0), true);
assert.equal(desktopFits(1024, 300, 60, 0), false); // too short for every chip
assert.equal(desktopFits(1280, 720, 0, 6), false); // six cards side by side are too narrow
console.log("wall: all checks passed");

import { incidentChanges } from "./wall.ts";
const before = new Map([["a|x", "ax"], ["b|y", "by"], ["c|z", "cz"]]);
const after = new Map([["a|x", "ax"], ["d|w", "dw"]]);
// b's feed was read and its incident is gone: resolved. c's feed failed: say nothing.
assert.deepEqual(incidentChanges(before, after, new Set(["a", "b", "d"])), { opened: ["dw"], resolved: ["by"] });
console.log("incidentChanges: all checks passed");

import { missed } from "./wall.ts";
{
  const ev = (name: string, start: number, end?: number, over = {}) => ({ name, item: { kind: "incident", state: end ? "ok" : "incident", upcoming: false, start: new Date(start), ...(end && { end: new Date(end) }), ...over } });
  const list = missed([ev("old", 10, 20), ev("closed while away", 10, 150), ev("came and went", 110, 120), ev("still open", 130), ev("open before", 50), ev("maintenance", 140, undefined, { kind: "maintenance" })], 100);
  assert.deepEqual(list.map((x) => [x.name, x.what]), [["closed while away", "resolved"], ["still open", "opened"], ["came and went", "resolved"]]);
  console.log("missed: all checks passed");
}

// A card stays on a closed incident for an hour, from a real time only, and never for maintenance or while anything is open.
import { JUST_RESOLVED_MS, justResolved, quietFor } from "./wall.ts";
{
  const t = Date.parse("2026-12-16T12:00:00Z");
  const m = 60_000;
  const step = (at: number, phase: string) => ({ at: new Date(at), phase });
  const ev = (over: object) => ({ kind: "incident", state: "ok", upcoming: false, start: new Date(t - 165 * m), end: new Date(t - 5 * m), steps: [] as { at: Date; phase: string }[], ...over });
  const closed = ev({});
  assert.deepEqual(justResolved([closed], t), { item: closed, ago: 5 * m, took: 160 * m }); // resolved 5 min ago, took 2h 40m
  assert.equal(justResolved([ev({ end: new Date(t - 61 * m) })], t), undefined); // 61 min ago: back to a quiet card
  assert.ok(JUST_RESOLVED_MS === 60 * m && justResolved([ev({ end: new Date(t - 59 * m) })], t));
  assert.equal(justResolved([ev({ state: "incident", end: undefined, start: new Date(t - m) }), closed], t), undefined); // another one is open
  assert.equal(justResolved([ev({ state: "maintenance", kind: "maintenance", end: undefined }), closed], t), undefined); // work under way
  assert.equal(justResolved([ev({ kind: "maintenance" })], t), undefined); // maintenance completed is not a resolved incident
  assert.equal(justResolved([ev({ kind: "maintenance" }), ev({ end: new Date(t - 3 * 60 * m) })], t), undefined); // nor does it hide an older incident's time
  assert.equal(justResolved([ev({ end: undefined })], t), undefined); // no end time and no Resolved update: no honest time
  const byStep = justResolved([ev({ end: undefined, steps: [step(t - 165 * m, "Investigating"), step(t - 12 * m, "Resolved")] })], t);
  assert.deepEqual([byStep?.ago, byStep?.took], [12 * m, 153 * m]); // the Resolved update stands in for the end
  assert.equal(justResolved([ev({ upcoming: true, state: "maintenance", kind: "maintenance", end: undefined }), closed], t)?.item, closed); // planned work is not open
  assert.equal(justResolved([ev({ start: new Date(t - 5 * m - 30_000) })], t)?.took, undefined); // a single-stamp feed claims no length
  assert.equal(justResolved([ev({ end: new Date(t + m) })], t)?.ago, 0); // a vendor clock a little ahead is not "in a minute"

  // The quiet line: minutes under an hour (it used to say "1 hour" minutes after an incident closed).
  assert.deepEqual(quietFor(12 * m), [12, "minutes"]);
  assert.deepEqual(quietFor(61 * m), [1, "hour"]);
  assert.deepEqual(quietFor(30_000), [1, "minute"]);
  assert.deepEqual(quietFor(5 * 60 * m), [5, "hours"]);
  assert.deepEqual(quietFor(50 * 60 * m), [2, "days"]);
  console.log("just resolved: all checks passed");
}

import { offPin, pinFeed, pinHealth, pinsFrom } from "./health.ts";
import { fingerprint } from "./wall-link.ts";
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
// The feed as the wall and the walls page's cards show it: pinning Paris drops the Ashburn incident, keeps the rest.
{
  const items = [
    { state: "incident", link: "https://x.test/incidents/inc1" },
    { state: "maintenance", upcoming: true, link: "https://x.test/incidents/mnt1" },
    { state: "ok", link: "https://x.test/incidents/old" },
  ];
  const feed = { title: "X", items };
  assert.deepEqual(pinFeed(feed, h, ["Regions / Paris"]).items.map((i) => i.link.split("/").pop()), ["mnt1", "old"]);
  assert.equal(pinFeed(feed, h, []), feed); // no pins: untouched
  assert.equal(pinFeed(feed, null, ["Regions / Paris"]), feed); // no health: can't judge, show everything
  assert.equal(pinFeed(feed, h, ["Renamed part"]), feed); // stale pins hide nothing
  assert.equal(pinFeed(feed, h, ["Regions"]).items.length, 3); // whole group pinned: the Ashburn incident is relevant
}
// A shared link's fingerprints become pins again from the parts the vendor has now.
{
  const prints = (...keys: string[]) => keys.map(fingerprint);
  assert.deepEqual(pinsFrom(h, prints("Regions / Paris")), ["Regions / Paris"]);
  assert.deepEqual(pinsFrom(h, prints("Regions")), ["Regions"]); // a whole group
  assert.deepEqual(pinsFrom(h, prints("Renamed part", "API")), ["API"]); // one renamed: the rest still count
  assert.equal(pinHealth(h, pinsFrom(h, prints("Renamed part"))), h); // none match: the whole vendor
  // "Part 46" and "Part 189" share a fingerprint, so choosing one shows both.
  const part = (name: string) => ({ name, status: "ok" as const });
  assert.deepEqual(pinsFrom({ ...h, parts: ["Part 46", "Part 47", "Part 189"].map(part) }, prints("Part 46")), ["Part 46", "Part 189"]);
}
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

// The reader: who is due, the failed-read case, and that a quiet cycle writes nothing.
import { cycle, due, dueList, type Env, type Row } from "./reader.ts";
import { readFeed } from "./parse.ts";
{
  const ok: Row = { id: "a", state: "ok", open: [], planned: [] };
  const busy: Row = { ...ok, id: "b", state: "incident" };
  const turns = (r: Row | undefined, id: string) => [0, 1, 2, 3, 4, 5, 6, 7].filter((m) => due({ id, url: "" }, r, m)).length;
  assert.equal(turns(undefined, "new"), 8); // never read: every minute until it has been
  assert.equal(turns(busy, "b"), 8); // open incident: every minute
  assert.equal(turns(ok, "a"), 2); // quiet: once every four minutes
  assert.equal(turns({ ...ok, unread: "x", fails: 1 }, "a"), 8); // one failure: try again next minute
  assert.equal(turns({ ...ok, unread: "x", fails: 2 }, "a"), 2); // keeps failing: back off to the quiet pace
  assert.equal(turns({ ...ok, planned: [{ title: "", link: "", kind: "maintenance", phase: "", at: "" }] }, "a"), 2); // planned work is not urgent
  const order = dueList([{ id: "a", url: "" }, { id: "b", url: "" }, { id: "new", url: "" }], new Map([["a", ok], ["b", busy]]), 0);
  assert.deepEqual(order.slice(0, 2).map((v) => v.id), ["new", "b"]); // a cap drops the quiet ones first

  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toUTCString();
  const feed = (state: string) =>
    `<rss><channel><title>T &amp; Co</title><item><title>API errors</title><link>https://x.test/i/1</link><pubDate>${day(0.01)}</pubDate>` +
    `<description><![CDATA[<p><strong>${state}</strong> - We are on it &amp; will update.</p>]]></description></item>` +
    `<item><title>Old one</title><link>https://x.test/i/0</link><pubDate>${day(9)}</pubDate><description>&lt;strong&gt;Resolved&lt;/strong&gt; - Fixed.</description></item></channel></rss>`;
  const parsed = readFeed(feed("Investigating"));
  assert.equal(parsed.title, "T & Co");
  assert.deepEqual(parsed.items.map((i) => [i.title, i.state, i.link]), [["API errors", "incident", "https://x.test/i/1"], ["Old one", "ok", "https://x.test/i/0"]]);
  assert.equal(parsed.items[0].summary, "Investigating - We are on it & will update.");
  assert.throws(() => readFeed("<html><body>Access denied</body></html>"));

  // A tiny world: one vendor, an in-memory database and file store, a clock we move by hand.
  const rows = new Map<string, Row>();
  const puts: string[] = [];
  let saves = 0, minute = 1, answer: () => Response = () => new Response(feed("Resolved"), { headers: { etag: "1" } });
  const sent: (string | null)[] = [];
  const env: Env = {
    db: { rows: async () => [...rows.values()], save: async (r) => void (saves++, r.forEach((x) => rows.set(x.id, x))), record: async () => {} },
    files: { put: async (_p, body) => void puts.push(body) },
    clock: { now: () => minute * 60_000 },
    fetch: (async (_u: string, init?: RequestInit) => (sent.push(new Headers(init?.headers).get("if-none-match")), answer())) as typeof fetch,
  };
  const v = [{ id: "a", url: "https://x.test/feed" }];
  const seen = () => JSON.parse(puts.at(-1)!).vendors.a;

  assert.deepEqual(await cycle(env, v), { read: 1, changed: 1, published: true }); // first read
  assert.equal(seen().state, "ok");
  assert.equal(seen().last.title, "API errors");

  // Quiet: asks "anything new?" with the etag, hears no, and writes nothing at all.
  answer = () => new Response(null, { status: 304 });
  const before = [saves, puts.length];
  for (minute = 6; minute <= 9; minute++) await cycle(env, v); // minute 5 and 10 are heartbeats; stay between them
  assert.deepEqual([saves, puts.length], before);
  assert.deepEqual(sent.slice(1), ["1"]); // read once in four minutes, conditionally

  // The page stops answering: marked unread in that same cycle, and the last known state is kept.
  answer = () => new Response("nope", { status: 503 });
  for (minute = 11; !rows.get("a")!.unread; minute++) await cycle(env, v);
  assert.equal(seen().unread, "The status page answered 503");
  assert.equal(seen().state, "ok");

  // It comes back with an open incident: unread clears, state flips, and it is now read every minute.
  answer = () => new Response(feed("Investigating"), { headers: { etag: "2" } });
  while (rows.get("a")!.unread) await cycle(env, v), minute++;
  assert.equal(seen().unread, undefined);
  assert.equal(seen().state, "incident");
  assert.equal(seen().open[0].title, "API errors");
  const n = sent.length;
  await cycle(env, v), minute++, await cycle(env, v);
  assert.equal(sent.length, n + 2);
  assert.equal(sent.at(-1), null); // and never conditionally while something is open
  console.log("reader: all checks passed");
}

// The Statuspage adapter, against a saved real answer (OpenAI's incidents, two Cloudflare maintenance windows).
import { readFileSync } from "node:fs";
import { statuspageItems } from "./adapters.ts";
import { rowFrom } from "./reader.ts";
{
  const items = statuspageItems(readFileSync(new URL("./samples/statuspage-summary.json", import.meta.url), "utf8"));
  const by = (t: string) => items.find((i) => i.title.startsWith(t))!;
  assert.equal(items.length, 4);
  const plugin = by("Some private plugin skills");
  assert.deepEqual([plugin.state, plugin.kind, plugin.phase, plugin.upcoming, plugin.end], ["incident", "incident", "Identified", false, undefined]);
  assert.equal(plugin.steps.length, 2);
  assert.ok(plugin.steps[0].at < plugin.steps[1].at); // oldest first
  assert.equal(plugin.start.toISOString(), "2026-12-15T20:25:28.000Z"); // no started_at here, so when it was opened
  assert.ok(plugin.update.length > 20 && plugin.link.startsWith("https://"));
  const lhr = by("LHR"), ewr = by("EWR");
  assert.deepEqual([lhr.state, lhr.kind, lhr.phase, lhr.upcoming], ["maintenance", "maintenance", "In progress", false]);
  assert.deepEqual([ewr.kind, ewr.upcoming, ewr.start.toISOString()], ["maintenance", true, "2026-12-16T07:00:00.000Z"]); // starts when scheduled, not when announced
  const row = rowFrom("x", items);
  assert.deepEqual([row.state, row.open.length, row.planned.map((p) => p.title)], ["incident", 3, ["EWR (Newark) on 2026-12-16"]]);
  assert.throws(() => statuspageItems("<html>Access denied</html>"));
  assert.throws(() => statuspageItems('{"error":"not found"}'));
  // NetSuite's page posts data for its own scripts as an "incident" every hour. It is dropped; the real one beside it is kept.
  const ns = JSON.parse(readFileSync(new URL("./samples/netsuite-incidents.json", import.meta.url), "utf8"));
  assert.ok(ns.incidents[0].name.startsWith("_system_metadata:eyJ") && ns.incidents[0].status === "monitoring");
  const real = statuspageItems(JSON.stringify(ns));
  assert.deepEqual(real.map((i) => [i.title, i.state, i.steps.length]), [["NetSuite Service | EU Frankfurt", "ok", 5]]);
  assert.equal(rowFrom("netsuite", real).state, "ok");
  // Any words in the title keep it: only the prefix and one unbroken base64 JSON object is data.
  for (const name of ["_system_metadata: logins failing", "_system_metadata:outage", `${ns.incidents[0].name} logins failing`, `Errors in ${ns.incidents[0].name}`])
    assert.equal(statuspageItems(JSON.stringify({ incidents: [{ ...ns.incidents[0], name }] }))[0]?.state, "incident", name);
  console.log("statuspage adapter: all checks passed");
}

// The Better Stack adapter, against a saved real answer (three finished Modal reports), then the same
// answer edited to cover what a quiet day's sample can't show: an open incident and a future window.
import { betterstackItems } from "./adapters.ts";
{
  const raw = readFileSync(new URL("./samples/betterstack-index.json", import.meta.url), "utf8");
  const items = betterstackItems(raw);
  assert.deepEqual(items.map((i) => [i.title, i.kind, i.state, i.phase]), [
    ["Control plane maintenance", "maintenance", "ok", "Completed"],
    ["Image pulls from Dockerhub rate limited", "incident", "ok", "Resolved"],
    ["Volume V1 and Deployment Degradation", "incident", "ok", "Resolved"],
  ]);
  assert.equal(items[0].link, "https://status.modal.com/incident/1150795");
  assert.equal(items[0].end!.toISOString(), "2026-12-13T15:50:55.428Z");
  assert.ok(items[1].end! > items[1].start && items[1].update.length > 20); // no end given: the last update closes it
  const quiet = rowFrom("modal", items);
  assert.deepEqual([quiet.state, quiet.open.length, quiet.last?.title], ["ok", 0, "Image pulls from Dockerhub rate limited"]);

  const j = JSON.parse(raw);
  const report = (id: string) => j.included.find((x: { id: string; type: string }) => x.type === "status_report" && x.id === id).attributes;
  report("1150460").aggregate_state = "some new word"; // wording never seen before must not read as fine
  Object.assign(report("1150795"), { starts_at: new Date(Date.now() + 86_400_000).toISOString(), ends_at: new Date(Date.now() + 90_000_000).toISOString(), aggregate_state: "maintenance" });
  const live = rowFrom("modal", betterstackItems(JSON.stringify(j)));
  assert.deepEqual([live.state, live.open.map((o) => o.title), live.planned.map((p) => p.title)], ["incident", ["Image pulls from Dockerhub rate limited"], ["Control plane maintenance"]]);
  assert.throws(() => betterstackItems('{"data":{}}'));
  console.log("better stack adapter: all checks passed");
}

// A real open Better Stack incident (Apollo, December 2026): the page calls it "degraded", not resolved.
{
  const row = rowFrom("apollo", betterstackItems(readFileSync(new URL("./samples/betterstack-open.json", import.meta.url), "utf8")));
  assert.deepEqual([row.state, row.open.map((o) => [o.title, o.phase])], ["incident", [["Upstream Integrations Provider Outage", "Degraded"]]]);
  console.log("better stack open incident: all checks passed");
}

// The adapters from the December 2026 survey, each against a saved real answer.
import { googleItems, herokuItems, ohdearItems, posthogItems, slackItems } from "./adapters.ts";
{
  const sample = (name: string) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8");
  const edit = (name: string, change: (j: any) => void) => { const j = JSON.parse(sample(name)); change(j); return JSON.stringify(j); }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const notJson = (read: (b: string) => unknown) => { assert.throws(() => read("<html>Access denied</html>")); assert.throws(() => read('{"error":"nope"}')); };

  // PostHog: two finished incidents and a finished maintenance window; then one made active.
  const ph = posthogItems(sample("posthog-status.json"), "https://www.posthogstatus.com");
  assert.deepEqual(ph.map((i) => [i.kind, i.state, i.phase]), [["incident", "ok", "Resolved"], ["incident", "ok", "Resolved"], ["maintenance", "ok", "Complete"]]);
  assert.equal(ph[0].title, "Application: elevated failure of /query API and Endpoints queries");
  assert.deepEqual([ph[0].start.toISOString(), ph[0].end!.toISOString(), ph[0].steps.map((s) => s.phase)], ["2026-12-15T15:59:26.914Z", "2026-12-15T16:24:30.962Z", ["Identified", "Resolved"]]);
  assert.ok(!ph[0].update.includes("<") && ph[0].update.startsWith("We’ve resolved")); // HTML stripped, newest update
  const phLive = rowFrom("posthog", posthogItems(edit("posthog-status.json", (j) => { const e = j.recent_incidents[0]; e.status = "identified"; e.updates.pop(); j.active_incidents = [e]; })));
  assert.deepEqual([phLive.state, phLive.open.length, phLive.open[0].phase], ["incident", 1, "Identified"]); // listed as both active and recent, counted once
  notJson(posthogItems);

  // Oh Dear: a past maintenance notice and two warnings that each recovered.
  const od = ohdearItems(sample("ohdear.json"), "https://status.laravel.com");
  assert.deepEqual(od.map((i) => [i.kind, i.state, i.phase]), [["incident", "ok", "Resolved"], ["incident", "ok", "Resolved"], ["maintenance", "ok", "Completed"]]);
  assert.equal(od[0].end!.getTime() - od[0].start.getTime(), 59_000); // closed by the recovery that followed it
  assert.equal(rowFrom("forge", od).state, "ok");
  const odOpen = rowFrom("forge", ohdearItems(edit("ohdear.json", (j) => { for (const d of Object.values<any>(j.updatesPerDay)) for (const u of Object.values<any>(d)) if (u.time === 1797072542) u.severity = "warning"; }))); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(odOpen.state, "incident"); // the last word is a warning
  const odDown = rowFrom("forge", ohdearItems(edit("ohdear.json", (j) => { j.monitors.ungrouped[0].status = "down"; j.summarizedStatus = "down"; })));
  assert.deepEqual([odDown.state, odDown.open[0].title], ["incident", "laravel.com is down"]); // nothing posted, but a monitor is down
  notJson(ohdearItems);

  // Google's format (Firebase): finished incidents; one with its end removed is open.
  const go = googleItems(sample("google-incidents.json"), "https://status.firebase.google.com");
  assert.deepEqual([go[0].state, go[0].phase, go[0].link], ["ok", "Resolved", "https://status.firebase.google.com/incidents/QQmQonpc4qppYhymd5rT"]);
  assert.ok(go[0].title.startsWith("Cloud Messaging: Safari users") && go[0].title.length <= 160);
  assert.deepEqual([go[0].start.toISOString(), go[0].end!.toISOString()], ["2026-11-26T14:57:00.000Z", "2026-11-26T17:31:00.000Z"]);
  const goOpen = rowFrom("firebase", googleItems(edit("google-incidents.json", (j) => { delete j[0].end; j[0].updates = j[0].updates.map((u: any) => ({ ...u, status: "SERVICE_DISRUPTION" })); }))); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.deepEqual([goOpen.state, goOpen.open[0].phase], ["incident", "Disruption"]);
  notJson(googleItems);

  // Slack: an active notice is an announcement, not an outage; finished incidents keep their times.
  const sl = slackItems(sample("slack-history.json"), "https://slack-status.com");
  assert.deepEqual(sl.map((i) => [i.kind, i.state, i.phase]), [["notice", "ok", "Notice"], ["incident", "ok", "Resolved"], ["incident", "ok", "Resolved"]]);
  assert.ok(sl[0].link.startsWith("https://slack-status.com/2026-12/") && !sl[0].update.includes("<p>"));
  assert.equal(rowFrom("slack", sl).state, "ok");
  const slOpen = rowFrom("slack", slackItems(edit("slack-history.json", (j) => { j[1].status = "active"; j[1].type = "outage"; })));
  assert.deepEqual([slOpen.state, slOpen.open.map((o) => o.phase)], ["incident", ["Outage"]]);
  notJson(slackItems);

  // Heroku: maintenance told apart from incidents; the end is the "resolved" update, not later edits.
  const he = herokuItems(sample("heroku-incidents.json"), "https://status.heroku.com");
  assert.deepEqual(he.map((i) => [i.title, i.kind, i.state, i.phase]), [
    ["Heroku Platform Maintenance", "maintenance", "ok", "Completed"],
    ["Heroku Service Degradation", "incident", "ok", "Resolved"],
    ["Heroku Feature Degradation", "incident", "ok", "Resolved"],
  ]);
  assert.deepEqual([he[2].end!.toISOString().slice(0, 16), he[2].link], ["2026-10-28T14:21", "https://status.heroku.com/incidents/" + he[2].link.split("/").pop()]);
  const heOpen = rowFrom("heroku", herokuItems(edit("heroku-incidents.json", (j) => { j[1].state = "open"; j[1].updates = j[1].updates.filter((u: any) => u.update_type !== "resolved"); }))); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.deepEqual([heOpen.state, heOpen.open.map((o) => o.title)], ["incident", ["Heroku Service Degradation"]]);
  notJson(herokuItems);

  // The Statuspage shape from other hosts: xAI's incident file, Webex's index file, incident.io's history.
  const xai = statuspageItems(sample("xai-incidents.json"), "https://status.x.ai");
  assert.deepEqual([xai[0].title, xai[0].state, xai[0].link, xai[0].steps.map((s) => s.phase)], ["Some Grok Bot messages not getting a reply", "ok", "https://status.x.ai", ["Investigating", "Resolved"]]);
  const webex = rowFrom("webex", statuspageItems(sample("webex-index.json"), "https://status.webex.com"));
  assert.deepEqual([webex.state, webex.open.length, webex.planned.length], ["ok", 0, 2]);
  assert.equal(statuspageItems(sample("webex-index.json"))[0].start.toISOString().slice(11, 16), "12:00"); // start_at, not when it was announced
  const fin = statuspageItems(sample("incidentio-incidents.json"));
  assert.deepEqual([fin[0].title, fin[0].state, fin[0].link.startsWith("https://www.finstatus.com/incidents/")], ["WhatsApp Conversations Failing", "ok", true]);
  console.log("survey adapters: all checks passed");
}

import { inOrder, moved } from "./wall.ts";
import { history, seeds, type Snapshot } from "./live.ts";
import { currentState as stateOf, loadFeed } from "./parse.ts";
{
  const wall = ["a", "b", "c", "d"].map((id) => ({ id }));
  assert.deepEqual(inOrder(wall).map((x) => x.id), ["a", "b", "c", "d"]); // no order yet: as it comes
  assert.deepEqual(inOrder(wall, ["c", "gone", "a"]).map((x) => x.id), ["c", "a", "b", "d"]); // unplaced ones follow, removed ones are ignored
  assert.deepEqual(moved(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]); // later: lands where c was
  assert.deepEqual(moved(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]); // earlier
  assert.deepEqual(moved(["a", "b"], "a", "zzz"), ["a", "b"]);
  // A crowded wall shows its calm services newest-incident-first. The first move must start from that, not from the
  // catalogue order, and a service with an open incident (x) keeps its place.
  assert.deepEqual(inSlots(["a", "x", "b", "c"], ["c", "a", "b"]), ["c", "x", "a", "b"]);
  assert.deepEqual(moved(inSlots(["a", "x", "b", "c"], ["c", "a", "b"]), "c", "a"), ["x", "a", "c", "b"]); // shown calm order becomes a, c, b
  assert.deepEqual(inSlots(["a", "b"], ["a", "b"]), ["a", "b"]); // shown as stored: nothing changes
  // Three tiles fit. "s" is in maintenance and arranged last: it still gets a tile, in its arranged place among them.
  const busy = (x: string) => (x === "s" ? 0 : 1);
  assert.deepEqual(fullFirst(["a", "b", "c", "d", "s"], 3, busy), ["a", "b", "s", "c", "d"]);
  assert.deepEqual(fullFirst(["a", "b", "c"], 3, busy), ["a", "b", "c"]); // everything fits: untouched
  assert.deepEqual(fullFirst(["s", "t", "a"], 1, (x) => (x === "a" ? 1 : 0)), ["s", "t", "a"]); // more busy than tiles: first come
  console.log("order: all checks passed");

  // The hosted reader's snapshot, as the wall's first paint.
  const at = "2026-12-16T12:00:00.000Z";
  const t = new Date(at).getTime();
  const ev = (title: string, kind: "incident" | "maintenance") => ({ title, link: `https://x.test/${title}`, kind, phase: "", at });
  const snap: Snapshot = {
    v: 1,
    at,
    vendors: {
      calm: { state: "ok", last: ev("old", "incident"), planned: [ev("soon", "maintenance")] },
      hot: { state: "incident", open: [ev("work", "maintenance"), ev("down", "incident")] },
      work: { state: "maintenance", open: [ev("work", "maintenance")] },
      blind: { state: "ok", unread: "The status page answered 429" },
      notice: { state: "incident", open: [ev("filed as work", "maintenance")] }, // the reader's verdict wins over the kind
      odd: { state: "incident" }, // says incident, lists none: left out, never painted green
    },
  };
  const seeded = seeds(snap, t + 60_000);
  for (const id of ["calm", "hot", "work", "notice"]) assert.equal(stateOf(seeded[id]), snap.vendors[id].state, id);
  assert.equal(seeded.odd, undefined);
  assert.equal(seeded.blind, undefined); // the reader could not read it: never painted green
  assert.ok(seeded.calm.items[0].upcoming && seeded.calm.items[1].end); // planned work is not "now"; the last incident is closed
  assert.deepEqual(seeds(snap, t + 11 * 60_000), {}); // the reader has stopped: a stale snapshot paints nothing
  assert.ok(seeds(snap, t + 9 * 60_000).calm); // a quiet reader writes every 5 minutes: 9 minutes old is still alive
  assert.deepEqual(seeds({ ...snap, v: 2 }, t), {}); // a shape this wall does not know

  // The reader's 30 days for a page this browser cannot read: used only while fresh and in step with the snapshot.
  const was = { id: "x", title: "old", link: "https://x.test/old", kind: "incident" as const, state: "ok" as const, phase: "Resolved", start: "2026-12-10T10:00:00.000Z", end: "2026-12-10T11:00:00.000Z", at: "2026-12-10T11:00:00.000Z", updates: [{ at: "2026-12-10T10:00:00.000Z", phase: "Investigating", text: "Looking" }, { at: "2026-12-10T11:00:00.000Z", phase: "Resolved" }] };
  const is = { ...was, title: "down", state: "incident" as const, phase: "Identified", start: at, end: undefined, at };
  const days = history({ v: 1, at, state: "incident", incidents: [was, is] }, seeded.hot, t + 60_000);
  assert.deepEqual(days?.items.map((i) => [i.title, i.state, i.update, i.steps.length]), [["down", "incident", "Looking", 2], ["old", "ok", "Looking", 2]]); // newest first, with the last thing said
  assert.equal(history({ v: 1, at, state: "incident", incidents: [was] }, seeded.hot, t + 60_000), null); // the snapshot says incident, the file does not: no guess
  assert.equal(history({ v: 1, at, state: "ok", incidents: [was, is] }, seeded.calm, t + 60_000), null);
  assert.equal(history({ v: 1, at, state: "ok", incidents: [was] }, seeded.calm, t + 11 * 60_000), null); // stale
  assert.ok(history({ v: 1, at, state: "ok", incidents: [was] }, seeded.calm, t + 60_000));
  assert.equal(history({ v: 1, at, state: "ok", unread: "The status page answered 429", incidents: [was] }, seeded.calm, t + 60_000), null); // the reader could not read it
  assert.equal(history({ v: 1, at, state: "incident", incidents: [was] }, seeded.calm, t + 60_000), null); // the file's verdict is not the snapshot's
  assert.equal(history({ v: 1, at, state: "ok", incidents: [was] }, seeded.calm, t - 11 * 60_000), null); // a slow clock does not make an old file fresh
  assert.deepEqual(seeds(snap, t - 11 * 60_000), {});
  console.log("live: all checks passed");
}

// The header's word on freshness: quiet while the feed is fresh, and only ever a time that came from a real read.
import { freshness } from "./live.ts";
{
  const t = Date.parse("2026-12-16T12:00:00Z");
  const m = 60_000;
  const base = { online: true, feed: true, read: t - m, now: t };
  assert.deepEqual(freshness({ ...base, at: t - 40_000 }), { kind: "live", at: t - 40_000 }); // fresh
  assert.deepEqual(freshness({ ...base, at: t - 11 * m }), { kind: "delayed", at: t - 11 * m }); // stale by 11 minutes
  assert.deepEqual(freshness({ ...base, at: t + 11 * m }), { kind: "delayed", at: t + 11 * m }); // a clock 11 minutes out is no fresher
  assert.deepEqual(freshness({ ...base, at: null }), { kind: "unreachable" }); // the feed could not be read
  assert.deepEqual(freshness({ ...base, online: false, at: t - 40_000 }), { kind: "offline", read: t - m }); // offline wins, with the last real read
  assert.deepEqual(freshness({ ...base, online: false, read: undefined, at: null }), { kind: "offline", read: undefined }); // nothing read yet: no time
  assert.deepEqual(freshness({ ...base, feed: false, at: null }), { kind: "live", read: t - m }); // no feed service: never "delayed"
  assert.deepEqual(freshness({ ...base, feed: false, at: t - 60 * m }), { kind: "live", read: t - m });
  console.log("freshness: all checks passed");
}

// With no relay, a failed direct read is only a failed read: it must be tried again, not remembered as a refusal.
{
  const realFetch = globalThis.fetch;
  const was = process.env.NEXT_PUBLIC_NO_RELAY;
  process.env.NEXT_PUBLIC_NO_RELAY = "1";
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new TypeError("network blip"); }) as typeof fetch;
  try {
    await assert.rejects(loadFeed("https://blip.test/feed"), /network blip/);
    await assert.rejects(loadFeed("https://blip.test/feed"), /network blip/);
    assert.equal(calls, 2); // the second refresh still read the page itself
    calls = 0;
    await assert.rejects(loadFeed("https://blip.test/other", true), /does not let a browser read it/);
    assert.equal(calls, 0); // a page known to refuse browsers is not fetched
  } finally {
    globalThis.fetch = realFetch;
    if (was === undefined) delete process.env.NEXT_PUBLIC_NO_RELAY;
    else process.env.NEXT_PUBLIC_NO_RELAY = was;
  }
  console.log("static wall: all checks passed");
}

// Logos: a catalogue vendor's comes from the feed service, by catalogue id, and only when one is set. A pasted custom
// feed gets none, so its address, which can be internal, is never sent. Nor does a saved entry's own domain or page.
import { POPULAR } from "./feeds.ts";
import { failedEarly, logoUrl } from "./logo.ts";
{
  const github = POPULAR.find((s) => s.id === "github")!;
  const feeds = "https://feeds.example";
  assert.equal(logoUrl(github, feeds), "https://feeds.example/v1/logo/github");
  assert.equal(logoUrl(github, ""), ""); // no feed service, no logo: the wall shows letters and contacts nobody
  assert.equal(logoUrl({ ...github, domain: "evil.example", page: "https://evil.example" }, feeds), logoUrl(github, feeds));
  for (const url of ["https://status.internal.corp/feed.rss", "http://10.0.0.5/history.atom", "https://status.example.com/history.rss"]) {
    const u = new URL(url);
    const custom = { id: `custom:${u.href}`, name: "Mine", url: u.href, page: u.origin, category: "Custom" };
    assert.equal(logoUrl(custom, feeds), "", url);
    assert.equal(logoUrl({ ...custom, domain: u.hostname }, feeds), "", url);
  }
  assert.ok(POPULAR.every((s) => logoUrl(s, feeds) === `${feeds}/v1/logo/${s.id}`));
  // The one picture of every logo (scripts/logo-sheet.mjs): each vendor is in it once, and it has a cell for each.
  const sheet = JSON.parse(readFileSync(new URL("./logo-sheet.json", import.meta.url), "utf8")) as { cols: number; rows: number; ids: string[] };
  assert.ok(sheet.ids.length > 900 && new Set(sheet.ids).size === sheet.ids.length && sheet.rows === Math.ceil(sheet.ids.length / sheet.cols));
  // A logo that failed before hydration (finished, no width) falls back; one still loading or loaded does not.
  assert.equal(failedEarly({ complete: true, naturalWidth: 0 }), true);
  assert.equal(failedEarly({ complete: false, naturalWidth: 0 }), false);
  assert.equal(failedEarly({ complete: true, naturalWidth: 64 }), false);
  assert.equal(failedEarly(null), false);
  console.log("logos: all checks passed");
}

// Suites and Microsoft, read in the browser with the same adapters as the reader (statuswire-feeds), against the same
// saved real answers (December 2026). Each event names the products it touches as its parts.
import { appleItems, azureDevopsItems, m365Items, salesforceItems } from "./adapters.ts";
{
  const sample = (name: string) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8");
  const gw = googleItems(sample("google-workspace-incidents.json"), "https://www.google.com/appsstatus/dashboard");
  assert.deepEqual([gw[0].title, gw[1].parts], ["ChromeOS: ChromeOS customers are experiencing issues installing version-pinned apps and extensions.", ["Gmail"]]);
  const sf = rowFrom("salesforce", salesforceItems(sample("salesforce-active.json"), "https://status.salesforce.com"));
  assert.deepEqual([sf.state, sf.open.map((o) => o.title)], ["incident", ["Agentforce: Degradation"]]);
  assert.deepEqual(appleItems(sample("apple-consumer.json")), []);
  assert.equal(rowFrom("appledeveloper", appleItems(sample("apple-developer.jsonp"))).state, "ok");
  assert.deepEqual(m365Items(sample("m365-consumer.json")), []);
  assert.equal(rowFrom("azuredevops", azureDevopsItems(sample("azuredevops-health.json"))).state, "maintenance");
  for (const id of ["googleworkspace", "salesforce", "apple", "appledeveloper", "m365", "azure", "azuredevops"]) assert.ok(POPULAR.some((s) => s.id === id && s.via), id);
  console.log("suite adapters: all checks passed");
}
// Pages with a data file of their own, each against a saved real answer (December 2026; Adobe's and Docusign's cut
// to a few entries), then edited for what the day's sample can't show.
import { adobeItems, algoliaItems, amplitudeItems, docusignItems, zendeskItems } from "./adapters.ts";
{
  const sample = (name: string) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8");
  const edit = (name: string, change: (j: any) => void) => { const j = JSON.parse(sample(name)); change(j); return JSON.stringify(j); }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const notJson = (read: (b: string) => unknown) => { assert.throws(() => read("<html>Access denied</html>")); assert.throws(() => read('{"error":"nope"}')); };

  // Zendesk: two finished incidents; services are named by their top level, a child service is left out.
  const zd = zendeskItems(sample("zendesk-incidents.json"), "https://status.zendesk.com");
  assert.deepEqual(zd.map((i) => [i.id, i.state, i.parts, i.end?.toISOString()]), [["10735", "ok", ["Workforce Management"], "2026-12-15T13:40:00.000Z"], ["10727", "ok", ["Sunshine Conversations"], "2026-12-14T07:52:06.000Z"]]);
  assert.equal(rowFrom("zendesk", zd).state, "ok");
  const zdOpen = rowFrom("zendesk", zendeskItems(edit("zendesk-incidents.json", (j) => Object.assign(j.data[0].attributes, { status: "investigating", resolvedAt: null }))));
  assert.deepEqual([zdOpen.state, zdOpen.open.map((o) => [o.title, o.phase])], ["incident", [["WFM is down - not loading", "Investigating"]]]);
  assert.equal(rowFrom("zendesk", zendeskItems(edit("zendesk-incidents.json", (j) => (j.data[1].attributes.status = "something new")))).state, "incident"); // not read as fine
  notJson(zendeskItems);

  // Algolia: "operational" on the day. Any other word is an incident; its downtime gives the start.
  assert.deepEqual(algoliaItems(sample("algolia-current.json")), []);
  const al = algoliaItems(edit("algolia-current.json", (j) => (j.global = { status: "degraded", downtime_periods: [{ s: Date.parse("2026-12-21T10:00:00Z") }] })), "https://status.algolia.com");
  assert.deepEqual(al.map((i) => [i.title, i.state, i.start.toISOString()]), [["Algolia: Degraded", "incident", "2026-12-21T10:00:00.000Z"]]);
  assert.equal(algoliaItems(edit("algolia-current.json", (j) => (j.global.status = "wobbly")))[0].state, "incident");
  notJson(algoliaItems);

  // Adobe: five finished incidents and four finished maintenance windows, each product named as a part.
  const ad = adobeItems(sample("adobe-events.json"), "https://status.adobe.com");
  assert.equal(ad.length, 9);
  assert.ok(ad.every((i) => i.state === "ok" && i.parts?.length && i.end));
  const aj = ad.find((i) => i.id === "202612210049")!;
  assert.deepEqual([aj.title, aj.phase, aj.start.toISOString(), aj.end!.toISOString()], ["Adobe Journey Optimizer: Trivial issue", "Resolved", "2026-12-21T22:18:19.000Z", "2026-12-21T22:45:00.000Z"]);
  assert.ok(aj.steps.every((s) => (s.text ?? "").startsWith("Adobe Journey Optimizer: ") && (s.text ?? "").length > 30)); // the English text, not a token
  assert.equal(rowFrom("adobe", ad).state, "ok");
  const opened = (j: any) => { const p: any = Object.values(j.incidentEvent.incidents["202612210049"].products)[0]; const t = String(Date.parse("2026-12-23T00:00:00Z") / 1000); p.history[t] = { ...Object.values(p.history)[0] as object, status: "Opened", messageTime: Number(t) }; }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const adOpen = rowFrom("adobe", adobeItems(edit("adobe-events.json", opened)));
  assert.deepEqual([adOpen.state, adOpen.open.map((o) => o.phase)], ["incident", ["Opened"]]);
  const started = (j: any) => { const m: any = Object.values(j.maintenanceEvent.maintenance)[0]; m.status = "Started"; }; // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(rowFrom("adobe", adobeItems(edit("adobe-events.json", started))).state, "maintenance");
  assert.throws(() => adobeItems(edit("adobe-events.json", (j) => (Object.values(j.maintenanceEvent.maintenance as Record<string, any>)[0].status = "Wobbly"))), /Wobbly/); // eslint-disable-line @typescript-eslint/no-explicit-any
  notJson(adobeItems);

  // Amplitude: eight finished incidents, times in UTC as the page reads them.
  const am = amplitudeItems(sample("amplitude-history.json"), "https://status.amplitude.com");
  assert.deepEqual([am.length, am[0].id, am[0].start.toISOString(), am[0].end!.toISOString(), am[0].link, am[0].steps.map((s) => s.phase)], [8, "641", "2026-12-16T22:33:54.000Z", "2026-12-16T23:49:05.000Z", "https://status.amplitude.com/incidents/641", ["Investigating", "Monitoring", "Resolved"]]);
  assert.equal(rowFrom("amplitude", am).state, "ok");
  const amOpen = rowFrom("amplitude", amplitudeItems(edit("amplitude-history.json", (j) => Object.assign(j.incidents[0], { current_status: "identified", resolved_at: null }))));
  assert.deepEqual([amOpen.state, amOpen.open[0].phase], ["incident", "Identified"]);
  const amPlanned = rowFrom("amplitude", amplitudeItems(edit("amplitude-history.json", (j) => Object.assign(j.incidents[1], { current_status: "investigating", scheduled_for: "2099-01-01 00:00:00" }))));
  assert.deepEqual([amPlanned.state, amPlanned.planned.length], ["ok", 1]);
  notJson(amplitudeItems);

  // Docusign: one maintenance under way on the day, one release announced, the rest finished or canceled.
  const ds = docusignItems(sample("docusign-incidents.json"), "https://health.docusign.com/status");
  const row = rowFrom("docusign", ds);
  assert.deepEqual([row.state, row.open.map((o) => o.kind), row.planned.length], ["maintenance", ["maintenance"], 1]);
  assert.deepEqual(ds.filter((i) => i.kind === "incident").map((i) => i.state), ["ok", "ok", "ok"]);
  assert.ok(ds.some((i) => i.phase === "Canceled" && i.state === "ok"));
  const dsOpen = rowFrom("docusign", docusignItems(edit("docusign-incidents.json", (j) => { const i = j.incidents.find((x: any) => x.type === "incident"); i.status = "investigating"; }))); // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(dsOpen.state, "incident");
  notJson(docusignItems);
  console.log("data-file adapters: all checks passed");
}


// Status.io feeds (GitLab, CoreWeave, DreamHost…): updates oldest first, "December 16, 2026 2:34PM UTC Resolved - …".
// Every entry used to read as open with no phase, the first (oldest) word deciding. statusio-coreweave.xml is a real
// read of Dec 17 2026 plus two HAND-EDITED entries (ids ending beef and cafe): the Argo CD incident with its Resolved
// update removed, so it is open, and the power maintenance as first announced, moved to Dec 21 so it is still to come.
// No real feed had an open incident or future maintenance that day.
import { statusIo } from "./parse.ts";
{
  const real = Date.now;
  Date.now = () => Date.parse("2026-12-16T23:00:00Z");
  try {
    const items = readFeed(readFileSync(new URL("./samples/statusio-coreweave.xml", import.meta.url), "utf8")).items;
    const by = (end: string) => items.find((i) => i.link.endsWith(end))!;
    const resolved = by("c6cb"), completed = by("ff3c"), active = by("848c"), open = by("beef"), planned = by("cafe");
    assert.deepEqual([resolved.state, resolved.kind, resolved.phase, resolved.upcoming], ["ok", "incident", "Resolved", false]);
    assert.deepEqual(resolved.steps.map((s) => s.phase), ["Investigating", "Identified", "Monitoring", "Identified", "Resolved"]);
    assert.deepEqual([resolved.start.toISOString(), resolved.end?.toISOString()], ["2026-12-16T05:54:00.000Z", "2026-12-16T14:34:00.000Z"]);
    assert.deepEqual([completed.state, completed.kind, completed.phase, completed.upcoming], ["ok", "maintenance", "Completed", false]);
    assert.equal(completed.start.toISOString(), "2026-12-14T11:00:00.000Z"); // from "Active", not the announcement
    assert.deepEqual([active.state, active.kind, active.phase, active.upcoming], ["maintenance", "maintenance", "Active", false]); // under way
    assert.deepEqual([open.state, open.kind, open.phase, open.end], ["incident", "incident", "Identified", undefined]);
    assert.deepEqual([planned.state, planned.kind, planned.phase, planned.upcoming], ["maintenance", "maintenance", "Scheduled", true]);
    const row = rowFrom("coreweave", items);
    assert.equal(row.state, "incident");
    assert.deepEqual(row.open.map((o) => [o.kind, o.phase]), [["incident", "Identified"], ["maintenance", "Active"]]);
    assert.deepEqual(row.planned.map((o) => o.phase), ["Scheduled"]);
  } finally {
    Date.now = real;
  }
  // GitLab stamps in 24-hour time.
  const gl = readFeed(readFileSync(new URL("./samples/statusio-gitlab.xml", import.meta.url), "utf8")).items[0];
  assert.deepEqual([gl.state, gl.kind, gl.phase, gl.steps.length, gl.end?.toISOString()], ["ok", "incident", "Resolved", 3, "2026-12-17T06:25:00.000Z"]);
  // DreamHost stamps in Pacific time; the item's link is an incident even when its title says "Maintenance".
  const dh = statusIo("December 14, 2026 1:48PM PST Monitoring - Applying a patch. December 15, 2026 5:10AM PST Resolved - Done.", "https://status.io/pages/incident/575f/1", new Date("2026-12-15T13:10:20Z"))!;
  assert.deepEqual([dh.phase, dh.said, dh.kind, dh.update], ["Resolved", "ok", "incident", "Done."]);
  assert.deepEqual(dh.steps.map((s) => s.at.toISOString()), ["2026-12-14T21:48:00.000Z", "2026-12-15T13:10:00.000Z"]);
  // A word it does not know is not an all clear; cancelled maintenance is over.
  assert.equal(statusIo("December 15, 2026 5:10AM UTC Postponed - Later.", "https://status.io/pages/incident/a/1", new Date("2026-12-15T05:10:00Z"))!.said, "incident");
  assert.equal(statusIo("December 15, 2026 5:10AM UTC Paused - Later.", "https://status.io/pages/maintenance/a/1", new Date("2026-12-15T05:10:00Z"))!.said, "maintenance");
  assert.equal(statusIo("December 15, 2026 5:10AM UTC Cancelled - Not needed.", "https://status.io/pages/maintenance/a/1", new Date("2026-12-15T05:10:00Z"))!.said, "ok");
  // Statuspage (newest first, "Dec 13, 21:00 UTC") is not mistaken for it and reads as before.
  assert.equal(statusIo("Dec 13 , 21:00 UTC Resolved - Fine. Dec 13 , 19:47 UTC Investigating - Looking.", "", new Date()), null);
  const sp = readFeed(
    `<rss version="2.0"><channel><title>s</title><item><title>Webhooks delayed</title><link>https://www.githubstatus.com/incidents/x</link><pubDate>Sun, 13 Dec 2026 21:00:12 +0000</pubDate>` +
      `<description>&lt;p&gt;&lt;small&gt;Dec &lt;var data-var='date'&gt;13&lt;/var&gt;, &lt;var data-var='time'&gt;21:00&lt;/var&gt; UTC&lt;/small&gt;&lt;br&gt;&lt;strong&gt;Resolved&lt;/strong&gt; - Fine.&lt;/p&gt;&lt;p&gt;&lt;small&gt;Dec &lt;var data-var='date'&gt;13&lt;/var&gt;, &lt;var data-var='time'&gt;19:47&lt;/var&gt; UTC&lt;/small&gt;&lt;br&gt;&lt;strong&gt;Investigating&lt;/strong&gt; - Looking.&lt;/p&gt;</description></item></channel></rss>`,
  ).items[0];
  assert.deepEqual([sp.state, sp.kind, sp.phase, sp.update, sp.steps.map((s) => s.phase)], ["ok", "incident", "Resolved", "Fine.", ["Investigating", "Resolved"]]);
  console.log("status.io feeds: all checks passed");
}

// Long-running incidents: open longer than three days, still shown but no longer a red card, the header or the count.
import { LONG_RUNNING_MS, isLongRunning, openIncidents, openAcross, wallState } from "./wall.ts";
{
  const now = Date.parse("2026-12-17T12:00:00Z");
  const h = 3_600_000;
  const at = (ms: number) => new Date(now - ms);
  const inc = (age: number, over: Partial<{ state: string; kind: string; upcoming: boolean }> = {}) => ({ kind: "incident", state: "incident", upcoming: false, start: at(age), ...over });
  assert.equal(LONG_RUNNING_MS, 3 * 24 * h);
  assert.equal(isLongRunning(inc(72 * h - 60_000), now), false); // just under three days
  assert.equal(isLongRunning(inc(72 * h), now), false); // exactly three days is not yet "longer than"
  assert.equal(isLongRunning(inc(72 * h + 60_000), now), true); // just over
  assert.equal(isLongRunning(inc(30 * 24 * h, { kind: "maintenance", state: "maintenance" }), now), false); // maintenance never is
  assert.equal(isLongRunning(inc(30 * 24 * h, { kind: "maintenance" }), now), false);
  assert.equal(isLongRunning(inc(30 * 24 * h, { state: "ok" }), now), false); // resolved never is
  assert.equal(isLongRunning(inc(30 * 24 * h, { upcoming: true }), now), false);

  // The saved Salesforce answer: "Agentforce: Degradation", started 2026-11-23 16:44 UTC, still open on 2026-12-17.
  const sample = readFileSync(new URL("./samples/salesforce-active.json", import.meta.url), "utf8");
  const sf = salesforceItems(sample, "https://status.salesforce.com");
  assert.deepEqual([sf[0].title, isLongRunning(sf[0], now), wallState(sf, now)], ["Agentforce: Degradation", true, "long"]);
  // The day it opened it was a fresh incident.
  assert.equal(wallState(sf, Date.parse("2026-11-25T12:00:00Z")), "incident");

  // Across the wall: the header list and the open count leave long-running incidents out; they are kept apart.
  const fresh = inc(2 * h);
  const all = [
    { source: { name: "Salesforce" }, item: sf[0] },
    { source: { name: "Cloudflare" }, item: fresh },
    { source: { name: "GitHub" }, item: inc(10 * 24 * h, { kind: "maintenance", state: "maintenance" }) },
  ];
  const { open, long } = openAcross(all, now);
  const down = [...new Set(open.filter((o) => o.item.state === "incident").map((o) => o.source.name))];
  assert.deepEqual(down, ["Cloudflare"]);
  assert.deepEqual(long.map((o) => o.source.name), ["Salesforce"]);
  assert.deepEqual(open.map((o) => o.source.name), ["Cloudflare", "GitHub"]); // old maintenance stays where it was
  assert.equal(verdict({ total: 6, down: down.map((name) => ({ name })), maint: [], unread: 0 }), "Cloudflare is reporting an incident");
  // Only long-running open: the header reads as when nothing is open.
  const onlyLong = openAcross(all.slice(0, 1), now);
  assert.deepEqual([onlyLong.open.length, onlyLong.long.length], [0, 1]);
  assert.equal(verdict({ total: 6, down: [], maint: [], unread: 0 }), "No reported incidents across 6 services");

  // A service with a fresh incident and a long-running one stays an incident, led by the fresh one.
  const mixed = [sf[0], fresh];
  assert.equal(wallState(mixed, now), "incident");
  const split = openIncidents(mixed, now);
  assert.deepEqual([split.fresh, split.long], [[fresh], [sf[0]]]);
  console.log("long-running: all checks passed");
}
