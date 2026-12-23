// Run: node --experimental-strip-types --no-warnings "app/feeds/[...path]/forward.check.ts"
// Drives the forwarder against a local server standing in for the feed service, which records what reached it.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { forward } from "./forward.ts";

type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };
let seen: Seen[] = [];
let elsewhere = 0;
const other = http.createServer((_, res) => (elsewhere++, res.end("somewhere else")));
await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
const away = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c)).on("end", () => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
    if (req.url === "/v1/away") return res.writeHead(302, { location: away }).end();
    if (req.url === "/v1/old.json") return res.writeHead(308, { location: "/feeds/v1/current.json" }).end();
    if (req.url === "/v1/slow") return; // never answers
    if (req.url === "/v1/drip") return res.writeHead(200).write("a"); // starts, never ends
    if (req.url === "/v1/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" }).write("data: one\n\n");
      return setTimeout(() => res.end("data: two\n\n"), 300);
    }
    if (req.headers["if-none-match"] === '"e1"') return res.writeHead(304, { etag: '"e1"' }).end();
    res.writeHead(200, {
      "content-type": "application/json", etag: '"e1"', "cache-control": "public, max-age=30", "access-control-allow-origin": "*", "content-security-policy": "default-src 'none'",
      "set-cookie": "a=1", "strict-transport-security": "max-age=31536000", connection: "x-hop", "x-hop": "1", "keep-alive": "timeout=5",
    }).end('{"v":1}');
  });
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const FEEDS_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

type Init = RequestInit & { env?: Record<string, string>; deadline?: number };
// The path is put in as written: `new Request` would tidy `..` and `\` away before the forwarder saw them.
const ask = (path: string, { env = {}, deadline, ...init }: Init = {}) => {
  const request = new Request("http://localhost:3080/", { duplex: "half", ...init } as RequestInit);
  Object.defineProperty(request, "url", { value: `http://localhost:3080${path}` });
  return forward(request, { FEEDS_URL, ...env }, deadline);
};
const reached = async (path: string, init?: Init) => {
  seen = [];
  const res = await ask(path, init);
  await res.text();
  return { status: res.status, got: seen[0] };
};

// --- No feed service: a plain 404, and nothing is asked for ---------------------------------------------------------------
{
  const res = await forward(new Request("http://localhost:3080/feeds/v1/current.json"), {});
  assert.deepEqual([res.status, res.headers.get("cache-control"), await res.text()], [404, "no-store", "This copy of statuswire has no feed service"]);
}

// --- An answer: status, body and caching headers come through; hop-by-hop headers, cookies and HSTS do not ----------------
{
  const res = await ask("/feeds/v1/badge/github.svg?style=flat");
  const h = (n: string) => res.headers.get(n);
  assert.deepEqual([res.status, await res.text(), seen.at(-1)!.url], [200, '{"v":1}', "/v1/badge/github.svg?style=flat"]);
  assert.deepEqual([h("etag"), h("cache-control"), h("access-control-allow-origin"), h("content-security-policy")], ['"e1"', "public, max-age=30", "*", "default-src 'none'"]);
  assert.deepEqual([h("set-cookie"), h("strict-transport-security"), h("connection"), h("x-hop"), h("keep-alive")], [null, null, null, null, null]);
  const same = await ask("/feeds/v1/current.json", { headers: { "if-none-match": '"e1"' } });
  assert.deepEqual([same.status, same.headers.get("etag"), await same.text()], [304, '"e1"', ""]);
  const head = await ask("/feeds/v1/current.json", { method: "HEAD" });
  assert.deepEqual([head.status, seen.at(-1)!.method, await head.text()], [200, "HEAD", ""]);
}

// --- Request headers: an allowlist. Cookies and anything about addresses, hosts or credentials are dropped or replaced ----
{
  const forged = {
    cookie: "session=secret", authorization: "Bearer aaaaaaaaaaaaaaaaaaaaaaaa", "x-real-ip": "203.0.113.66", "x-forwarded-for": "203.0.113.66", "cf-connecting-ip": "203.0.113.66",
    "x-forwarded-host": "evil.example", "x-forwarded-proto": "https", "x-forwarded-prefix": "/evil", forwarded: "for=203.0.113.66", "proxy-authorization": "Basic eA==", "x-anything": "1",
  };
  const { got } = await reached("/feeds/mcp", { method: "POST", body: "{}", headers: { ...forged, host: "wall.example", accept: "application/json", "content-type": "application/json", "mcp-protocol-version": "2025-06-18", origin: "https://wall.example" } });
  assert.deepEqual(Object.keys(got.headers).toSorted(), ["accept", "connection", "content-length", "content-type", "host", "mcp-protocol-version", "origin", "x-forwarded-prefix", "x-forwarded-proto"]);
  assert.deepEqual([got.headers.host, got.headers["x-forwarded-proto"], got.headers["x-forwarded-prefix"], got.body], ["wall.example", "http", "/feeds", "{}"]);
  // With a public address set, that is the one passed on, whatever Host says.
  const set = (await reached("/feeds/mcp", { headers: { host: "evil.example" }, env: { WALL_URL: "https://status.example/" } })).got.headers;
  assert.deepEqual([set.host, set["x-forwarded-proto"]], ["status.example", "https"]);
}

// --- The visitor's address: only from the header the install's proxy sets, and only its right-most entry ------------------
{
  const env = { RELAY_CLIENT_IP_HEADER: "cf-connecting-ip" };
  const from = async (headers: Record<string, string>) => (await reached("/feeds/v1/current.json", { headers, env })).got.headers["x-real-ip"];
  assert.equal(await from({ "cf-connecting-ip": "198.51.100.7", "x-real-ip": "203.0.113.66" }), "198.51.100.7");
  assert.equal(await from({ "cf-connecting-ip": "203.0.113.66, 198.51.100.7" }), "198.51.100.7");
  assert.equal(await from({ "cf-connecting-ip": "2001:db8::1" }), "2001:db8::1");
  for (const bad of ["not an address", "198.51.100.7:1234", ""]) assert.equal(await from({ "cf-connecting-ip": bad, "x-real-ip": "203.0.113.66" }), undefined, bad);
}

// --- Authorization: one alert's own addresses, on the methods that read it, in an alert key's shape, and nowhere else -----
{
  const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const KEY = `Bearer ${"Ab3_-xYz9".repeat(5)}`;
  const auth = async (method: string, path: string, authorization = KEY) => {
    const { got } = await reached(path, { method, headers: { authorization, cookie: "a=1" } });
    assert.equal(got?.headers.cookie, undefined);
    return got ? got.headers.authorization : "not sent";
  };
  // Status, Match this wall, Delete (and the stop link, which is a DELETE with its own key), Send test.
  for (const [method, path] of [["GET", ""], ["PATCH", ""], ["DELETE", ""], ["POST", "/test"]]) assert.equal(await auth(method, `/feeds/v1/alerts/${ID}${path}`), KEY, method + path);
  // Dropped on every other path, and on these paths with another method.
  for (const [method, path] of [
    ["GET", "/feeds/v1/current.json"], ["GET", "/feeds/v1/health.json"], ["GET", "/feeds/v1/vendors/github.json"], ["GET", "/feeds/v1/badge/github.svg"], ["GET", "/feeds/v1/logo/github"], ["POST", "/feeds/mcp"],
    ["GET", "/feeds/v1/alerts"], ["POST", "/feeds/v1/alerts"], ["POST", `/feeds/v1/alerts/${ID}`], ["GET", `/feeds/v1/alerts/${ID}/test`], ["DELETE", `/feeds/v1/alerts/${ID}/test`], ["GET", `/feeds/v1/alerts/${ID}/other`], ["GET", `/feeds/v1/alerts/${ID}.json`], ["GET", "/feeds/v1/alerts/not-an-id"],
  ])
    assert.equal(await auth(method, path), undefined, `${method} ${path}`);
  // Another scheme, or a key that is too long, too short or oddly shaped.
  for (const odd of ["Basic dXNlcjpwYXNz", "Token abcdefghijklmnopqrstuvwxyz", `Bearer ${"a".repeat(101)}`, `Bearer ${"a".repeat(19)}`, `Bearer ${"a".repeat(30)}.${"b".repeat(30)}`, `Bearer ${"a".repeat(30)} x`, `Bearer  ${"a".repeat(30)}`, `bearer ${"a".repeat(30)}`, `${KEY}, ${KEY}`])
    assert.equal(await auth("GET", `/feeds/v1/alerts/${ID}`, odd), undefined, odd);
  // Path tricks. Plain dots and backslashes are tidied before the path is judged, and the tidied path is what is sent;
  // anything encoded, empty or odd is refused. Either way the key reaches that one alert's address or none.
  for (const [trick, to] of [
    [`/feeds/v1/alerts/${ID}/../../current.json`, "/v1/current.json"], [`/feeds/v1/alerts/${ID}/%2e%2e/%2e%2e/current.json`, "/v1/current.json"], [`/feeds/v1/alerts/${ID}\\..\\..\\current.json`, "/v1/current.json"],
    [`/feeds/v1/current.json/../alerts/${ID}`, `/v1/alerts/${ID}`], [`/feeds/v1/alerts/./${ID}`, `/v1/alerts/${ID}`],
    ...[`/feeds/v1/alerts/${ID}%2f..%2f..%2fcurrent.json`, `/feeds/v1/alerts%2f${ID}`, `/feeds/v1/alerts/${ID}%5c..`, `/feeds/v1//alerts/${ID}`, `/feeds//v1/alerts/${ID}`, `/feeds/v1/alerts/${ID}/`, `/feeds/v1/alerts/${ID};x`, `/feeds/v1/alerts/${ID}%00`, `/feeds/v1/alerts/${ID}/%252e%252e/current.json`, "/feeds", "/feeds/", "/feeds/..", "/feeds/../v1/current.json", "/feedsx/v1/current.json", "/feeds/@evil.example", "/feeds/http://evil.example/", "//evil.example/feeds/v1/current.json"].map((t) => [t, undefined]),
  ] as [string, string | undefined][]) {
    const { status, got } = await reached(trick, { headers: { authorization: KEY } });
    assert.deepEqual([status, got?.url, got?.headers.authorization], [to ? 200 : 404, to, to?.includes("alerts") ? KEY : undefined], trick);
  }
}

// --- Limits: redirects are handed back, bodies are capped with or without a length, and nothing waits for ever ------------
{
  const gone = await ask("/feeds/v1/away");
  assert.deepEqual([gone.status, gone.headers.get("location"), elsewhere], [302, away, 0]);
  assert.equal((await ask("/feeds/v1/old.json")).headers.get("location"), "/feeds/v1/current.json");

  const big = "x".repeat(64 * 1024 + 1);
  assert.deepEqual([await reached("/feeds/mcp", { method: "POST", body: big, headers: { "content-length": String(big.length) } })].map((r) => [r.status, r.got]), [[413, undefined]]);
  const endless = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(16 * 1024)) });
  assert.deepEqual([await reached("/feeds/mcp", { method: "POST", body: endless })].map((r) => [r.status, r.got]), [[413, undefined]]);
  assert.equal((await reached("/feeds/mcp", { method: "POST", body: big.slice(1) })).got.body.length, 64 * 1024);

  assert.equal((await ask("/feeds/v1/slow", { deadline: 200 })).status, 504);
  const stalled = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) }); // a body that never finishes
  assert.equal((await ask("/feeds/mcp", { method: "POST", body: stalled, deadline: 200 })).status, 504);
  await assert.rejects((await ask("/feeds/v1/drip", { deadline: 200 })).text());
  // A visitor who leaves takes the request to the feed service with them.
  const leaving = new AbortController();
  setTimeout(() => leaving.abort(), 100);
  assert.equal((await ask("/feeds/v1/slow", { signal: leaving.signal })).status, 502);

  const down = await ask("/feeds/v1/current.json", { env: { FEEDS_URL: "http://127.0.0.1:1" } });
  assert.deepEqual([down.status, await down.text()], [502, "The feed service could not be reached"]);
}

// --- An event stream arrives as it is written, not all at the end ----------------------------------------------------------
{
  const reader = (await ask("/feeds/v1/stream")).body!.getReader();
  const start = Date.now();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "data: one\n\n");
  assert.ok(Date.now() - start < 200);
  assert.equal(new TextDecoder().decode((await reader.read()).value), "data: two\n\n");
}

for (const s of [server, other]) {
  s.closeAllConnections();
  s.close();
}
console.log("feed service forwarder: all checks passed");
