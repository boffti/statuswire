// Run: node --experimental-strip-types --no-warnings app/api/feed/relay.check.ts
// Needs no network: DNS answers come from injected resolvers, and the only sockets opened are to a server on 127.0.0.1.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { checkTarget, guardedLookup, type Hop, type HopFn, isBlockedAddress, nodeHop, RelayError, relayFetch, type Resolve } from "./relay.ts";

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
const viaLookup = (resolve: Resolve, all: boolean) =>
  new Promise((ok, fail) => guardedLookup(resolve)("evil.test", { all }, (err, address) => (err ? fail(err) : ok(address))));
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
  res.writeHead(200, { "content-type": "application/rss+xml" });
  res.end('<?xml version="1.0"?><rss version="2.0"><channel><title>ok</title></channel></rss>');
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
// A gzip bomb is counted after decompression.
await refused(relayFetch("https://bomb.test/", { hop: (_, s) => nodeHop(resolveTo("127.0.0.1"), testWorld)(new URL(`http://bomb.test:${port}/bomb`), s) }), 413);
await refused(relayFetch("https://slow.test/", { timeoutMs: 50, hop: (_, signal) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason))) }), 504);
await refused(relayFetch("https://img.test/", { hop: serve("image/png", [enc("<rss>")]) }), 415);
await refused(relayFetch("https://page.test/", { hop: serve("text/html", [enc("<!doctype html><html><body>hi</body></html>")]) }), 422);
await refused(relayFetch("https://json.test/", { hop: serve("application/json", [enc("{not json")]) }), 422);
assert.deepEqual(await relayFetch("https://ok.test/", { hop: serve("text/html; charset=utf-8", [enc('<rss version="2.0"><channel/></rss>')]) }), { body: '<rss version="2.0"><channel/></rss>', json: false });
assert.deepEqual(await relayFetch("https://ok.test/", { hop: serve("application/json", [enc('{"a":1}')]) }), { body: '{"a":1}', json: true });
assert.equal((await relayFetch(`https://ok.test/`, { hop: (_, s) => nodeHop(resolveTo("127.0.0.1"), testWorld)(new URL(`http://ok.test:${port}/feed`), s) })).json, false);
server.close();
console.log("limits on size, time and type: all checks passed");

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

const h = (o: Record<string, string>) => new Headers(o);
assert.equal(clientKey(h({ "x-forwarded-for": "203.0.113.9, 198.51.100.7" }), undefined), "198.51.100.7");
assert.equal(clientKey(h({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4" }), "cf-connecting-ip"), "203.0.113.9");
assert.equal(clientKey(h({ "x-forwarded-for": "2001:db8:1:2:3:4:5:6" }), undefined), "2001:db8:1:2::/64");
assert.equal(clientKey(h({ "x-forwarded-for": "2001:db8:1:2::9" }), undefined), "2001:db8:1:2::/64");
assert.equal(clientKey(h({ "x-forwarded-for": "::ffff:203.0.113.9" }), undefined), "203.0.113.9");
assert.equal(clientKey(h({}), undefined), "unknown");

// The route: the N+1th request from one client gets 429 with Retry-After, before any fetch is attempted.
const { GET } = await import("./route.ts");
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
