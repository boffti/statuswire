// Run: node --experimental-strip-types --no-warnings app/api/feed/route.check.ts
// Drives the real route handler end to end with no network. In this process only, every name resolves to 127.0.0.1 and
// 127.0.0.1 counts as a public address, so feeds are served by a local server. It listens on 127.0.0.1:8443 because the
// relay only connects to ports 80, 443, 8080 and 8443; that port must be free. The DNS client itself is checked in
// relay.check.ts. Time is moved forward by hand to start fresh limit windows and expire the cache.
import assert from "node:assert/strict";
import { Resolver } from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import v8 from "node:v8";
import vm from "node:vm";

const PORT = 8443;
const isPublic = net.BlockList.prototype.check;
net.BlockList.prototype.check = function (this: net.BlockList, address: string, type?: net.IPVersion) {
  return address === "127.0.0.1" ? false : isPublic.call(this, address, type);
} as typeof isPublic;
Resolver.prototype.resolve4 = (async () => ["127.0.0.1"]) as never;
Resolver.prototype.resolve6 = (async () => []) as never;
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const nextMinute = () => (skew += 61_000);

// The feed server: counts requests per host and path. /hold waits for release(); /big is a 50 kB feed; /missing is a 404.
const hits = new Map<string, number>();
const count = (key: string) => hits.get(key) ?? 0;
let release = () => {};
let held = new Promise<void>((r) => (release = r));
const server = http.createServer(async (req, res) => {
  const host = String(req.headers.host).replace(`:${PORT}`, "");
  const path = String(req.url).split("?")[0];
  for (const k of [host, `${host}${path}`]) hits.set(k, count(k) + 1);
  if (path === "/hold") await held;
  if (path === "/missing") return res.writeHead(404).end();
  if (path === "/json") return res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
  res.writeHead(200, { "content-type": "application/rss+xml" });
  res.end(`<rss version="2.0"><channel><title>${path === "/big" ? "a".repeat(50_000) : "ok"}</title></channel></rss>`);
});
await new Promise<void>((ok, fail) => server.once("error", fail).listen(PORT, "127.0.0.1", ok));

const { GET } = await import("./route.server.ts");
const ask = (client: string, url: string) =>
  GET({ headers: new Headers({ "x-forwarded-for": client }), nextUrl: new URL(`http://localhost/api/feed?url=${encodeURIComponent(url)}`) } as never);
const feed = (host: string, path = "/feed") => `http://${host}:${PORT}${path}`;
const statuses = async (asks: Promise<Response>[]) => (await Promise.all(asks)).map((r) => r.status);

// --- A success: re-labelled, sandboxed, cached for a minute, one upstream fetch for many concurrent asks -------------------
nextMinute();
let r = await ask("198.51.100.1", feed("a.test"));
assert.equal(r.status, 200);
assert.equal(await r.text(), '<rss version="2.0"><channel><title>ok</title></channel></rss>');
assert.equal(r.headers.get("content-type"), "application/xml; charset=utf-8");
assert.equal(r.headers.get("x-content-type-options"), "nosniff");
assert.equal(r.headers.get("content-security-policy"), "default-src 'none'; sandbox");
assert.equal(r.headers.get("cache-control"), "public, s-maxage=60, stale-while-revalidate=120");
r = await ask("198.51.100.1", feed("a.test", "/json"));
assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
assert.equal(r.headers.get("content-security-policy"), "default-src 'none'; sandbox");
// Cached: another client, and the same URL spelt differently, don't reach the feed host again.
assert.equal((await ask("198.51.100.2", feed("a.test"))).status, 200);
assert.equal((await ask("198.51.100.3", `http://A.TEST:${PORT}/feed#top`)).status, 200);
assert.equal(count("a.test/feed"), 1, "served from the cache");
nextMinute();
assert.equal((await ask("198.51.100.2", feed("a.test"))).status, 200);
assert.equal(count("a.test/feed"), 2, "fetched again once the minute is up");
// Coalesced: five asks while the first fetch is in flight make one upstream request.
const five = Array.from({ length: 5 }, (_, i) => ask(`198.51.100.${10 + i}`, feed("a.test", "/hold")));
release();
assert.deepEqual(await statuses(five), [200, 200, 200, 200, 200]);
assert.equal(count("a.test/hold"), 1, "coalesced into one fetch");
// Failures are not cached.
assert.deepEqual([(await ask("198.51.100.1", feed("a.test", "/missing"))).status, (await ask("198.51.100.1", feed("a.test", "/missing"))).status], [502, 502]);
assert.equal(count("a.test/missing"), 2);
console.log("route success, cache and coalescing: all checks passed");

// --- Limits ------------------------------------------------------------------------------------------------------------------
// One client can't spend a feed host's budget for everyone: cache-busting and 404s cost only that client's own share.
nextMinute();
for (let i = 0; i < 15; i++) assert.equal((await ask("203.0.113.66", feed("victim.test", `/missing?${i}`))).status, 502);
for (let i = 0; i < 15; i++) assert.equal((await ask("203.0.113.66", `${feed("victim.test")}?bust=${i}`)).status, 200);
r = await ask("203.0.113.66", `${feed("victim.test")}?bust=x`);
assert.equal(r.status, 429, "30 upstream fetches per client per host");
assert.ok(Number(r.headers.get("retry-after")) >= 1);
assert.equal((await ask("203.0.113.66", `http://victim.test.:${PORT}/feed?bust=y`)).status, 429, "a trailing dot is the same host");
assert.equal((await ask("198.51.100.1", feed("victim.test"))).status, 200, "another client's refresh still goes through");

// A client's cache misses are capped across hosts, well below the overall budget; other clients are unaffected.
nextMinute();
for (let i = 0; i < 120; i++) assert.equal((await ask("203.0.113.67", feed(`h${i}.test`))).status, 200);
assert.equal((await ask("203.0.113.67", feed("h120.test"))).status, 429, "120 upstream fetches per client");
assert.equal((await ask("203.0.113.67", feed("h0.test"))).status, 200, "cache hits still answer");
assert.equal((await ask("198.51.100.1", feed("h121.test"))).status, 200);

// IPv6 clients are one client per /56: rotating addresses inside it doesn't buy more.
nextMinute();
for (let i = 0; i < 120; i++) assert.equal((await ask(`2001:db8:7:${(i % 256).toString(16)}::${i}`, feed(`v${i}.test`))).status, 200);
assert.equal((await ask("2001:db8:7:ff::ffff", feed("v120.test"))).status, 429);
assert.equal((await ask("2001:db8:7:100::1", feed("v121.test"))).status, 200, "the next /56 is another client");

// The shared ceiling per feed host is ten clients' worth, not one.
nextMinute();
for (let i = 0; i < 300; i++) assert.equal((await ask(`192.0.2.${Math.floor(i / 30)}`, `${feed("big.test")}?n=${i}`)).status, 200);
assert.equal((await ask("192.0.2.200", `${feed("big.test")}?n=x`)).status, 429, "300 upstream fetches per host from everyone");
assert.equal((await ask("192.0.2.200", feed("small.test"))).status, 200);

// The overall budget: 600 upstream fetches a minute, whoever asks. (A sender forging x-forwarded-for can spend this alone;
// see route.server.ts.)
nextMinute();
for (let i = 0; i < 600; i++) assert.equal((await ask(`192.0.2.${Math.floor(i / 100)}`, feed(`o${i}.test`))).status, 200);
assert.equal((await ask("192.0.2.250", feed("o600.test"))).status, 429);

// At most 32 upstream fetches at once; the 33rd is told to come back, without waiting.
nextMinute();
held = new Promise<void>((r) => (release = r));
const flight = Array.from({ length: 32 }, (_, i) => ask(`192.0.2.${i}`, feed(`c${i}.test`, "/hold")));
r = (await Promise.race([ask("192.0.2.99", feed("c32.test")), new Promise<null>((ok) => setTimeout(ok, 500, null))])) ?? new Response(null, { status: 0 });
release();
assert.equal(r.status, 503, "the 33rd concurrent fetch is turned away");
assert.equal(r.headers.get("retry-after"), "2");
assert.deepEqual(await statuses(flight), Array(32).fill(200));
assert.equal((await ask("192.0.2.99", feed("c32.test"))).status, 200, "and gets in once there is room");
console.log("route limits: all checks passed");

// --- The cache is bounded: 500 entries, and expired entries are dropped --------------------------------------------------
nextMinute();
for (let i = 0; i <= 500; i++) assert.equal((await ask(`192.0.2.${Math.floor(i / 100)}`, feed(`e${i}.test`))).status, 200);
assert.equal((await ask("192.0.2.10", feed("e500.test"))).status, 200);
assert.equal(count("e500.test"), 1, "the newest entry is still cached");
assert.equal((await ask("192.0.2.10", feed("e0.test"))).status, 200);
assert.equal(count("e0.test"), 2, "the oldest was evicted at 500 entries");

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc") as () => void;
const heap = () => (gc(), gc(), process.memoryUsage().heapUsed);
nextMinute();
for (let i = 0; i < 400; i++) assert.equal((await (await ask(`192.0.2.${Math.floor(i / 100)}`, feed(`m${i}.test`, "/big"))).text()).length, 50_059);
const full = heap();
nextMinute(); // all 400 (~20 MB) have expired; the next insert drops them
assert.equal((await ask("192.0.2.1", feed("after.test"))).status, 200);
const after = heap();
assert.ok(full - after > 15_000_000, `expired entries still held: heap went from ${(full / 1e6).toFixed(1)} MB to ${(after / 1e6).toFixed(1)} MB`);
console.log("route cache bounds: all checks passed");

server.close();
