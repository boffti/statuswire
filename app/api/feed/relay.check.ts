// Run: node --experimental-strip-types --no-warnings app/api/feed/relay.check.ts
// Needs no network: DNS answers come from injected resolvers, and the only sockets opened are to a server on 127.0.0.1.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { checkTarget, dnsResolve, guardedLookup, type Hop, type HopFn, isBlockedAddress, nodeHop, RelayError, relayFetch, type Resolve } from "./relay.ts";

const refused = async (p: Promise<unknown> | (() => unknown), status: number) => {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    assert.ok(e instanceof RelayError, `expected RelayError, got ${e}`);
    assert.equal(e.status, status, e.message);
    return e;
  }
  assert.fail(`expected a ${status} refusal`);
};
const fam = (a: string) => (a.includes(":") ? 6 : 4);
const resolveTo = (...addrs: string[]): Resolve => async () => addrs.map((address) => ({ address, family: fam(address) }));
const noHop: HopFn = () => assert.fail("must not connect");

// --- Addresses ---------------------------------------------------------------------------------------------------
for (const ip of [
  "127.0.0.1", "127.255.255.254", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1",
  "100.100.100.200", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.0.192", "168.63.129.16",
  "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "::127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::",
  "fc00::1", "fd00:ec2::254", "fe80::1", "febf::1", "fec0::1", "ff02::1", "2001:db8::1", "2001::1", "not-an-ip", "fe80::1%lo0",
]) assert.equal(isBlockedAddress(ip), true, `${ip} should be blocked`);
for (const ip of ["93.184.215.14", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700::6810:84e5", "2a00:1450:4001::200e"])
  assert.equal(isBlockedAddress(ip), false, `${ip} should be allowed`);
console.log("addresses: all checks passed");

// --- URL shape, and IP literals in every encoding ------------------------------------------------------------------
for (const raw of [
  "http://127.0.0.1/feed", "http://2130706433/", "http://0x7f000001/", "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://127.1/",
  "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://169.254.169.254/latest/meta-data/", "http://[fd00:ec2::254]/",
]) await refused(() => checkTarget(raw), 403);
for (const raw of ["file:///etc/passwd", "gopher://a.example/", "ftp://a.example/", "http://user:pw@a.example/", "http://a.example:22/", "http://a.example:6379/", "not a url", `https://a.example/${"x".repeat(2100)}`])
  await refused(() => checkTarget(raw), 400);
assert.equal(checkTarget("https://status.example.com:443/feed.rss#x").href, "https://status.example.com/feed.rss");
assert.equal(checkTarget("http://status.example.com:8080/feed").port, "8080");
// relayFetch refuses literals before any connection is attempted.
await refused(relayFetch("http://2130706433/", { hop: noHop }), 403);
console.log("targets: all checks passed");

// --- The socket's lookup: names that resolve somewhere private are refused ------------------------------------------
const viaLookup = (resolve: Resolve, all: boolean, host = "evil.test", blocked = isBlockedAddress) =>
  new Promise((ok, fail) => guardedLookup(resolve, blocked)(host, { all }, (err, address) => (err ? fail(err) : ok(address))));
for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "::ffff:127.0.0.1", "fd00::1"]) {
  await refused(viaLookup(resolveTo(ip), true), 403);
  await refused(viaLookup(resolveTo(ip), false), 403);
}
await refused(viaLookup(resolveTo("93.184.215.14", "10.0.0.1"), true), 403); // one bad answer spoils the lot
assert.deepEqual(await viaLookup(resolveTo("93.184.215.14"), true), [{ address: "93.184.215.14", family: 4 }]);
assert.equal(await viaLookup(resolveTo("93.184.215.14"), false), "93.184.215.14");

// Through real http.request / https.request: the injected lookup is the one the socket uses (no network, no real DNS).
for (const proto of ["http", "https"]) {
  for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "::ffff:127.0.0.1"]) {
    await refused(nodeHop(resolveTo(ip))(new URL(`${proto}://evil.test/feed`), AbortSignal.timeout(2000)), 403);
  }
}
console.log("lookup: all checks passed");

// --- Pinning: the address that was checked is the address that is connected to --------------------------------------
// In this test world only 127.0.0.1 counts as public, and the DNS server rebinds to 127.0.0.2 after its first answer.
const seen: string[] = [];
const server = http.createServer((req, res) => {
  seen.push(`${req.headers.host} ${req.url} from ${req.socket.localAddress}`);
  if (req.url === "/bomb") {
    res.writeHead(200, { "content-type": "application/rss+xml", "content-encoding": "gzip" });
    return res.end(zlib.gzipSync(Buffer.alloc(20_000_000, "a"))); // ~20 kB on the wire, 20 MB unpacked
  }
  const rss = '<?xml version="1.0"?><rss version="2.0"><channel><title>ok</title></channel></rss>';
  const coded: Record<string, [string, Buffer]> = {
    "/brbomb": ["br", zlib.brotliCompressSync(Buffer.alloc(5_000_000, "a"))],
    "/deflate": ["deflate", zlib.deflateSync(rss)],
    "/deflateraw": ["deflate", zlib.deflateRawSync(rss)],
    "/gzipgzip": ["gzip, gzip", zlib.gzipSync(zlib.gzipSync(rss))],
    "/brgzip": ["gzip, br", zlib.brotliCompressSync(zlib.gzipSync(rss))],
    "/stackbomb": ["gzip, gzip", zlib.gzipSync(zlib.gzipSync(Buffer.alloc(5_000_000, "a")))],
    "/triple": ["gzip, gzip, gzip", zlib.gzipSync(zlib.gzipSync(zlib.gzipSync(rss)))],
    "/zstd": ["zstd", Buffer.from(rss)],
    "/garbage": ["gzip", Buffer.from("not gzip at all")],
  };
  const c = coded[req.url ?? ""];
  if (c) {
    res.writeHead(200, { "content-type": "application/rss+xml", "content-encoding": c[0] });
    return res.end(c[1]);
  }
  res.writeHead(200, { "content-type": "application/rss+xml" });
  res.end(rss);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as AddressInfo).port;
let answers = 0;
const rebinding: Resolve = async () => [{ address: answers++ === 0 ? "127.0.0.1" : "127.0.0.2", family: 4 }];
const testWorld = (ip: string) => ip !== "127.0.0.1";
const pinned = nodeHop(rebinding, testWorld);
const first = await pinned(new URL(`http://feed.test:${port}/feed`), AbortSignal.timeout(2000));
for await (const chunk of first.body) void chunk;
assert.equal(first.status, 200);
assert.equal(answers, 1, "one resolution per connection");
assert.deepEqual(seen, [`feed.test:${port} /feed from 127.0.0.1`]);
await refused(pinned(new URL(`http://feed.test:${port}/feed`), AbortSignal.timeout(2000)), 403); // the rebound answer
assert.equal(seen.length, 1, "the rebound address was never connected to");
console.log("pinning: all checks passed");

// --- Redirects: every hop goes through the same checks ---------------------------------------------------------------
const redirectTo = (location: string): Hop => ({ status: 302, location, type: "text/html", body: [], cancel() {} });
const hosts: string[] = [];
// public.test redirects; whatever it points at is fetched with the real hop and a resolver that knows the private names.
const realHop = nodeHop(resolveTo("10.0.0.7"));
const mixed: HopFn = (url, signal) => (hosts.push(url.hostname), url.hostname === "public.test" ? Promise.resolve(redirectTo(String(url.searchParams.get("to")))) : realHop(url, signal));
await refused(relayFetch("https://public.test/?to=http://169.254.169.254/latest/meta-data/", { hop: mixed }), 403);
await refused(relayFetch("https://public.test/?to=http://[::ffff:127.0.0.1]/", { hop: mixed }), 403);
await refused(relayFetch("https://public.test/?to=http://2130706433/", { hop: mixed }), 403);
await refused(relayFetch("https://public.test/?to=http://intranet.test/feed", { hop: mixed }), 403); // resolves to 10.0.0.7
await refused(relayFetch("https://public.test/?to=file:///etc/passwd", { hop: mixed }), 400);
let loops = 0;
await refused(relayFetch("https://a.test/", { hop: async () => (loops++, redirectTo("https://a.test/")) }), 502);
assert.equal(loops, 4, "first request plus three redirects");
// The route's per-host limit runs before every hop, redirect targets included.
const before: string[] = [];
await refused(relayFetch("https://public.test/?to=https://b.test/", { hop: mixed, beforeHop: (u) => before.push(u.hostname) }), 403);
assert.deepEqual(before, ["public.test", "b.test"]);
console.log("redirects: all checks passed");

// --- Size, time and content type ---------------------------------------------------------------------------------------
const serve = (type: string, body: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, onCancel = () => {}): HopFn => async () => ({ status: 200, type, body, cancel: onCancel });
const enc = (s: string) => new TextEncoder().encode(s);
let cancelled = false;
let produced = 0;
async function* endless() {
  for (;;) {
    produced++;
    yield new Uint8Array(65_536);
  }
}
await refused(relayFetch("https://big.test/", { hop: serve("application/rss+xml", endless(), () => (cancelled = true)) }), 413);
assert.ok(cancelled && produced <= 17, `cut off after ${produced} chunks`);
// A gzip bomb is counted after decompression, and so is every step of a stacked encoding.
const local = (path: string): HopFn => (_, s) => nodeHop(resolveTo("127.0.0.1"), testWorld)(new URL(`http://x.test:${port}${path}`), s);
for (const path of ["/bomb", "/brbomb", "/stackbomb"]) await refused(relayFetch("https://bomb.test/", { hop: local(path) }), 413);
// Encodings main's fetch() decoded: zlib and raw deflate, and stacked codings (two at most).
for (const path of ["/deflate", "/deflateraw", "/gzipgzip", "/brgzip"])
  assert.equal((await relayFetch("https://x.test/", { hop: local(path) })).body, '<?xml version="1.0"?><rss version="2.0"><channel><title>ok</title></channel></rss>', path);
for (const path of ["/triple", "/zstd", "/garbage"]) await refused(relayFetch("https://x.test/", { hop: local(path) }), 502);
await refused(relayFetch("https://slow.test/", { timeoutMs: 50, hop: (_, signal) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason))) }), 504);
await refused(relayFetch("https://img.test/", { hop: serve("image/png", [enc("<rss>")]) }), 415);
// Feeds served as octet-stream get the same body sniff as text/plain.
for (const type of ["application/octet-stream", "binary/octet-stream"]) {
  assert.deepEqual(await relayFetch("https://bin.test/", { hop: serve(type, [enc('<rss version="2.0"/>')]) }), { body: '<rss version="2.0"/>', json: false });
  assert.deepEqual(await relayFetch("https://bin.test/", { hop: serve(type, [enc('{"a":1}')]) }), { body: '{"a":1}', json: true });
  await refused(relayFetch("https://bin.test/", { hop: serve(type, [new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) }), 422);
}
await refused(relayFetch("https://page.test/", { hop: serve("text/html", [enc("<!doctype html><html><body>hi</body></html>")]) }), 422);
// JavaScript only as status data: plain JSON, or JSON in one callback (Apple), which comes back unwrapped. Never code.
assert.deepEqual(await relayFetch("https://js.test/", { hop: serve("text/javascript", [enc('jsonCallback({"services":[]});')]) }), { body: '{"services":[]}', json: true });
assert.deepEqual(await relayFetch("https://js.test/", { hop: serve("text/javascript", [enc('{"services":[]}')]) }), { body: '{"services":[]}', json: true });
await refused(relayFetch("https://js.test/", { hop: serve("application/javascript", [enc('alert(1);fetch("/x")')]) }), 422);
await refused(relayFetch("https://js.test/", { hop: serve("text/javascript", [enc('f({"a":1}); evil()')]) }), 422);
await refused(relayFetch("https://js.test/", { hop: serve("text/javascript", [enc('<rss version="2.0"/>')]) }), 422);
await refused(relayFetch("https://json.test/", { hop: serve("application/json", [enc("{not json")]) }), 422);
assert.deepEqual(await relayFetch("https://ok.test/", { hop: serve("text/html; charset=utf-8", [enc('<rss version="2.0"><channel/></rss>')]) }), { body: '<rss version="2.0"><channel/></rss>', json: false });
assert.deepEqual(await relayFetch("https://ok.test/", { hop: serve("application/json", [enc('{"a":1}')]) }), { body: '{"a":1}', json: true });
assert.equal((await relayFetch(`https://ok.test/`, { hop: (_, s) => nodeHop(resolveTo("127.0.0.1"), testWorld)(new URL(`http://ok.test:${port}/feed`), s) })).json, false);
console.log("limits on size, time, type and encoding: all checks passed");

// --- DNS: names are resolved on the event loop, not the threadpool, and the deadline cancels them ----------------------
// A DNS server on 127.0.0.1: fast.test is 127.0.0.1, private.test is 10.0.0.1, *.slow never answers, the rest don't exist.
import dgram from "node:dgram";
import { readFile } from "node:fs/promises";
const dnsServer = dgram.createSocket("udp4");
let slowAsked = 0;
dnsServer.on("message", (q, from) => {
  let i = 12;
  const labels: string[] = [];
  for (; q[i]; i += q[i] + 1) labels.push(q.toString("latin1", i + 1, i + 1 + q[i]));
  const name = labels.join(".").toLowerCase();
  if (name.endsWith(".slow")) return void slowAsked++;
  const ip = ({ "fast.test": "127.0.0.1", "private.test": "10.0.0.1" } as Record<string, string>)[name];
  const answer = ip && q.readUInt16BE(i + 1) === 1 ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ip.split(".").map(Number)]) : Buffer.alloc(0);
  const head = Buffer.alloc(12);
  q.copy(head, 0, 0, 2);
  head.writeUInt16BE(ip ? 0x8180 : 0x8183, 2); // a response; NXDOMAIN for names we don't know
  head.writeUInt16BE(1, 4);
  head.writeUInt16BE(answer.length ? 1 : 0, 6);
  dnsServer.send(Buffer.concat([head, q.subarray(12, i + 5), answer]), from.port, from.address);
});
await new Promise<void>((r) => dnsServer.bind(0, "127.0.0.1", r));
const viaDns = dnsResolve([`127.0.0.1:${dnsServer.address().port}`]);
assert.deepEqual(await viaDns("fast.test"), [{ address: "127.0.0.1", family: 4 }]);
// The same guarantees hold with this resolver: one checked answer, the whole checked list for `all: true`, and a name
// that resolves somewhere private is refused, through the real http.request too.
assert.equal(await viaLookup(viaDns, false, "fast.test", testWorld), "127.0.0.1");
assert.deepEqual(await viaLookup(viaDns, true, "fast.test", testWorld), [{ address: "127.0.0.1", family: 4 }]);
await refused(viaLookup(viaDns, true, "private.test", testWorld), 403);
await refused(nodeHop(viaDns)(new URL("http://private.test/feed"), AbortSignal.timeout(2000)), 403);
// /etc/hosts is not consulted: localhost goes to the DNS server like any name, which here says it doesn't exist.
await refused(viaLookup(viaDns, true, "localhost"), 502);
// Names whose servers never answer: the fetch's deadline cancels the query (the resolver's own timeout is 5 s).
let t = Date.now();
await refused(relayFetch("http://never.slow/", { timeoutMs: 200, hop: nodeHop(viaDns) }), 504);
assert.ok(Date.now() - t < 1500, `cancelled after ${Date.now() - t}ms`);
// Eight of them pending (twice libuv's 4 threads) don't hold up an unrelated fetch, or file reads on the threadpool.
const stuck = Array.from({ length: 8 }, (_, i) => relayFetch(`http://n${i}.slow/`, { timeoutMs: 1500, hop: nodeHop(viaDns) }).catch((e) => e.status));
while (slowAsked < 16) await new Promise((r) => setTimeout(r, 10)); // every A and AAAA query is out
t = Date.now();
await readFile(import.meta.filename);
assert.ok(Date.now() - t < 500, `a file read waited ${Date.now() - t}ms behind pending lookups`);
t = Date.now();
const fastHop: HopFn = (_, sig) => nodeHop(viaDns, testWorld)(new URL(`http://fast.test:${port}/feed`), sig); // resolved by viaDns
assert.equal((await relayFetch("http://fast.test/feed", { hop: fastHop })).json, false);
assert.ok(Date.now() - t < 1000, `an unrelated fetch waited ${Date.now() - t}ms behind pending lookups`);
assert.deepEqual(await Promise.all(stuck), Array(8).fill(504));
dnsServer.close();
server.close();
console.log("dns: all checks passed");

// --- Rate limits ---------------------------------------------------------------------------------------------------------
import { clientKey, Window } from "./limit.ts";
const w = new Window(3, 60_000);
const t0 = 1_000_000;
assert.deepEqual([w.take("a", t0), w.take("a", t0 + 1), w.take("a", t0 + 2)], [0, 0, 0]);
assert.equal(w.take("a", t0 + 3), 60, "the N+1th is refused with the seconds to wait");
assert.equal(w.take("a", t0 + 59_500), 1);
assert.equal(w.take("b", t0 + 3), 0, "other keys are counted apart");
assert.equal(w.take("a", t0 + 60_000), 0, "recovers once the window has passed");
const crowd = new Window(1, 1000, 100);
for (let i = 0; i < 5000; i++) crowd.take(`k${i}`, t0);
assert.ok((crowd as unknown as { hits: Map<string, unknown> }).hits.size <= 100, "memory stays bounded");
// A full table of live keys: each new key evicts the oldest without scanning the table (was ~2e8 steps here, now ~2e4).
const full = new Window(1, 60_000, 10_000);
for (let i = 0; i < 10_000; i++) full.take(`live${i}`, t0);
t = Date.now();
for (let i = 0; i < 20_000; i++) full.take(`new${i}`, t0 + 1);
assert.ok(Date.now() - t < 250, `20k new keys into a full table took ${Date.now() - t}ms`);
assert.equal((full as unknown as { hits: Map<string, unknown> }).hits.size, 10_000);
assert.equal(full.take("new19999", t0 + 2), 60, "the newest keys are the ones kept");
// Finished windows are dropped before live ones.
const mixed2 = new Window(1, 1000, 3);
mixed2.take("old", t0);
mixed2.take("live1", t0 + 900);
mixed2.take("live2", t0 + 900);
mixed2.take("newer", t0 + 1000); // "old" has finished: it goes, the live ones stay
assert.deepEqual([...(mixed2 as unknown as { hits: Map<string, unknown> }).hits.keys()], ["live1", "live2", "newer"]);

const h = (o: Record<string, string>) => new Headers(o);
assert.equal(clientKey(h({ "x-forwarded-for": "203.0.113.9, 198.51.100.7" }), undefined), "198.51.100.7");
assert.equal(clientKey(h({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4" }), "cf-connecting-ip"), "203.0.113.9");
// IPv6 clients are counted by /56.
assert.equal(clientKey(h({ "x-forwarded-for": "2001:db8:1:2:3:4:5:6" }), undefined), "2001:db8:1:0::/56");
assert.equal(clientKey(h({ "x-forwarded-for": "2001:db8:1:2::9" }), undefined), "2001:db8:1:0::/56");
assert.equal(clientKey(h({ "x-forwarded-for": "2001:DB8:1:ff::1" }), undefined), "2001:db8:1:0::/56");
assert.equal(clientKey(h({ "x-forwarded-for": "2001:db8:1:1ff::1" }), undefined), "2001:db8:1:100::/56");
// IPv4-mapped and -compatible forms are their IPv4 address, in any case, each its own client.
assert.equal(clientKey(h({ "x-forwarded-for": "::ffff:203.0.113.9" }), undefined), "203.0.113.9");
assert.equal(clientKey(h({ "x-forwarded-for": "::FFFF:203.0.113.9" }), undefined), "203.0.113.9");
assert.equal(clientKey(h({ "x-forwarded-for": "::ffff:cb00:7109" }), undefined), "203.0.113.9");
assert.equal(clientKey(h({ "x-forwarded-for": "::203.0.113.9" }), undefined), "203.0.113.9");
assert.notEqual(clientKey(h({ "x-forwarded-for": "::198.51.100.1" }), undefined), clientKey(h({ "x-forwarded-for": "::198.51.100.2" }), undefined));
assert.equal(clientKey(h({}), undefined), "unknown");

// The route: the N+1th request from one client gets 429 with Retry-After, before any fetch is attempted.
const { GET } = await import("./route.server.ts");
const ask = (ip: string) => GET({ headers: h({ "x-forwarded-for": ip }), nextUrl: new URL("http://localhost/api/feed") } as never);
for (let i = 0; i < 240; i++) assert.equal((await ask("203.0.113.50")).status, 400);
const limited = await ask("203.0.113.50");
assert.equal(limited.status, 429);
assert.ok(Number(limited.headers.get("retry-after")) >= 1);
assert.equal(limited.headers.get("cache-control"), "no-store");
assert.equal((await ask("203.0.113.51")).status, 400, "another client is unaffected");
const literal = await GET({ headers: h({ "x-forwarded-for": "203.0.113.52" }), nextUrl: new URL("http://localhost/api/feed?url=http://0x7f.1/") } as never);
assert.equal(literal.status, 403);
console.log("rate limits: all checks passed");
