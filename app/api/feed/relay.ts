// What the feed relay may reach, how it connects, and how much it reads. The route wires this to the request and the limits.
//
// The rule: the relay never talks to a private, loopback, link-local, CGNAT, multicast or cloud-metadata address. The check
// runs inside the socket's own DNS lookup, so the address that was checked is the address that gets connected to: there is
// no second resolution for a rebinding DNS server to answer differently. Every redirect hop goes through the same door.
import { Resolver } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import zlib from "node:zlib";

export const MAX_BYTES = 1_000_000;
export const MAX_REDIRECTS = 3;
export const TIMEOUT_MS = 10_000; // the whole fetch, every hop and the body included
const PORTS = new Set(["", "80", "443", "8080", "8443"]); // "" is the scheme's default port

export class RelayError extends Error {
  status: number;
  retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

// IPv4: every special-purpose block that isn't the public internet (RFC 6890 and friends).
const V4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) V4.addSubnet(net, bits, "ipv4");
V4.addAddress("168.63.129.16"); // Azure's host endpoint: a public address only reachable from inside Azure
// IPv6: only global unicast (2000::/3) is allowed. That alone refuses ::, ::1, IPv4-mapped and -compatible forms, NAT64,
// unique-local, link-local, site-local and multicast. Then the parts of 2000::/3 that tunnel to or stand in for something else.
const GLOBAL6 = new BlockList();
GLOBAL6.addSubnet("2000::", 3, "ipv6");
const V6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) V6.addSubnet(net, bits, "ipv6");

export function isBlockedAddress(ip: string): boolean {
  try {
    const v = isIP(ip);
    if (v === 4) return V4.check(ip, "ipv4");
    if (v === 6) return !GLOBAL6.check(ip, "ipv6") || V6.check(ip, "ipv6");
  } catch {
    // unparseable (a zone id, say): refuse
  }
  return true;
}

// The shape of a URL we will try at all. The WHATWG parser has already turned decimal, hex and octal hosts
// (http://2130706433/, http://0x7f.1/) into dotted IPv4, so a literal address is checked here, before any connection.
export function checkTarget(raw: string): URL {
  if (raw.length > 2048) throw new RelayError(400, "URL too long");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RelayError(400, "Not a URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new RelayError(400, "Only http and https URLs");
  if (url.username || url.password) throw new RelayError(400, "No credentials in the URL");
  if (!PORTS.has(url.port)) throw new RelayError(400, "Port not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isBlockedAddress(host)) throw new RelayError(403, "Address not allowed");
  url.hash = "";
  return url;
}

export type Resolve = (host: string, signal?: AbortSignal) => Promise<{ address: string; family: number }[]>;
export const LOOKUP_TIMEOUT_MS = 5_000;

// Names are resolved by asking DNS servers directly (c-ares, A and AAAA in parallel) rather than with dns.lookup.
// dns.lookup is getaddrinfo on libuv's threadpool (4 threads by default, shared with file and crypto work) and can't be
// cancelled, so a handful of names whose servers never answer used to hold every thread for the full deadline and stall
// unrelated lookups. These queries run on the event loop, each on its own resolver that the fetch's deadline cancels.
// What that changes: /etc/hosts and the OS resolver's search domains are not consulted. A name that only exists there
// (localhost, a Docker or Compose service name, an intranet short name) does not resolve and the relay answers
// 502 "Feed host did not resolve"; if a DNS server answers one with a private address, it is refused as before.
// `servers` overrides the system's DNS servers (from /etc/resolv.conf), for the checks.
export function dnsResolve(servers?: string[], timeoutMs = LOOKUP_TIMEOUT_MS): Resolve {
  return async (host, signal) => {
    const resolver = new Resolver({ timeout: timeoutMs, tries: 1 });
    if (servers) resolver.setServers(servers);
    const cancel = () => resolver.cancel();
    signal?.addEventListener("abort", cancel);
    const none = (e: NodeJS.ErrnoException) => {
      if (e.code === "ENODATA" || e.code === "ENOTFOUND") return [];
      throw e;
    };
    try {
      if (signal?.aborted) throw signal.reason;
      const [v4, v6] = await Promise.all([resolver.resolve4(host).catch(none), resolver.resolve6(host).catch(none)]);
      return [...v4.map((address) => ({ address, family: 4 })), ...v6.map((address) => ({ address, family: 6 }))];
    } finally {
      signal?.removeEventListener("abort", cancel);
      resolver.cancel(); // the other family's query, if one side failed first
    }
  };
}

// A lookup for the socket: resolve once, refuse the host if any address is off-limits, hand the socket only checked
// addresses (the whole checked list when Node asks with `all: true`, as it does for happy-eyeballs connects).
export function guardedLookup(resolve: Resolve, blocked = isBlockedAddress, signal?: AbortSignal): LookupFunction {
  return (host, options, callback) => {
    resolve(host, signal)
      .then((all) => {
        if (all.some((a) => blocked(a.address))) throw new RelayError(403, "Address not allowed");
        const fam = options.family === 4 || options.family === "IPv4" ? 4 : options.family === 6 || options.family === "IPv6" ? 6 : 0;
        const ok = fam ? all.filter((a) => a.family === fam) : all;
        if (!ok.length) throw new RelayError(502, "Feed host did not resolve");
        if (options.all) callback(null, ok);
        else callback(null, ok[0].address, ok[0].family);
      })
      .catch((err: NodeJS.ErrnoException) => callback(err, "", 0));
  };
}

export type Hop = {
  status: number;
  location?: string;
  type: string;
  encoding?: string; // the content-encoding header; the body is still encoded
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
  cancel: () => void;
};
export type HopFn = (url: URL, signal: AbortSignal) => Promise<Hop>;

const HEADERS = {
  "user-agent": "statuswire/0.1 (+status feed reader)",
  accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.1",
  "accept-encoding": "gzip, deflate, br",
};

// One request, no redirects followed, on a one-off agent (so no keep-alive socket to another host, and no
// environment proxy, which would make the proxy the thing we resolve). `resolve` and `blocked` are injectable for the checks.
export function nodeHop(resolve: Resolve = dnsResolve(), blocked = isBlockedAddress): HopFn {
  return (url, signal) =>
    new Promise((ok, fail) => {
      const lookup = guardedLookup(resolve, blocked, signal);
      const req = (url.protocol === "https:" ? https : http).request(url, { agent: false, lookup, signal, headers: HEADERS }, (res) => {
        // Belt and braces: the peer we actually reached must pass the same test.
        const peer = res.socket?.remoteAddress;
        if (!peer || blocked(peer)) {
          res.destroy();
          return fail(new RelayError(403, "Address not allowed"));
        }
        ok({
          status: res.statusCode ?? 0,
          location: res.headers.location,
          type: String(res.headers["content-type"] ?? ""),
          encoding: String(res.headers["content-encoding"] ?? ""),
          body: res,
          cancel: () => res.destroy(),
        });
      });
      req.on("error", fail);
      req.end();
    });
}

// The content codings, outermost last as sent, or null if we can't decode them. Two at most (`gzip, gzip` turns up).
function codings(header = ""): string[] | null {
  const list = header.toLowerCase().split(",").map((c) => c.trim()).filter((c) => c && c !== "identity");
  return list.length <= 2 && list.every((c) => ["gzip", "x-gzip", "deflate", "br"].includes(c)) ? list : null;
}

// Undo the codings, each step capped at `max` bytes of output, so a small bomb is cut off at the same line as a large plain
// body and never inflates past it. "deflate" is meant to be zlib-wrapped but some servers send raw deflate; the zlib
// header (CM = 8, header divisible by 31) tells them apart, as browsers and fetch do.
function decode(buf: Buffer, list: string[], max: number): Buffer {
  const opts = { maxOutputLength: max };
  try {
    for (const c of [...list].reverse()) {
      if (c === "br") buf = zlib.brotliDecompressSync(buf, opts);
      else if (c !== "deflate") buf = zlib.gunzipSync(buf, opts);
      else if (buf.length > 1 && (buf[0] & 0x0f) === 8 && ((buf[0] << 8) | buf[1]) % 31 === 0) buf = zlib.inflateSync(buf, opts);
      else buf = zlib.inflateRawSync(buf, opts);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new RelayError(413, "Feed too large");
    throw new RelayError(502, "Could not decode the feed");
  }
  return buf;
}

// Reads at most `max` bytes off the wire; decode() applies the same cap after decompression.
async function readCapped(hop: Hop, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of hop.body) {
      size += chunk.byteLength;
      if (size > max) throw new RelayError(413, "Feed too large");
      chunks.push(chunk);
    }
  } finally {
    hop.cancel();
  }
  return Buffer.concat(chunks);
}

const FEED_ROOT = /<(rss|feed|rdf:RDF)[\s>]/i;
const isJson = (s: string) => {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
};

export type Fetched = { body: string; json: boolean };
type Options = { hop?: HopFn; beforeHop?: (url: URL) => void; timeoutMs?: number; maxBytes?: number };

// Fetch a feed, following up to MAX_REDIRECTS redirects by hand, each one checked like the first.
// Only feeds and JSON status data come back, so this isn't a general-purpose proxy.
export async function relayFetch(raw: string, { hop = nodeHop(), beforeHop, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES }: Options = {}): Promise<Fetched> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = checkTarget(raw);
  try {
    for (let n = 0; ; n++) {
      beforeHop?.(url);
      const res = await hop(url, signal);
      if (res.status >= 300 && res.status < 400 && res.location) {
        res.cancel();
        if (n === MAX_REDIRECTS) throw new RelayError(502, "Too many redirects");
        url = checkTarget(new URL(res.location, url).href);
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.cancel();
        throw new RelayError(502, `Upstream returned ${res.status}`);
      }
      // Some feed hosts (Better Stack) label RSS as text/html, and some serve feeds as octet-stream, so those are let in
      // here and must still sniff as a feed below. The route always re-labels what it returns, with nosniff and a sandbox.
      const type = res.type.split(";")[0].trim().toLowerCase();
      const anyText = type === "text/plain" || type === "application/octet-stream" || type === "binary/octet-stream";
      // Apple serves its status data as JavaScript: JSON, or JSON wrapped in one callback. Only the JSON comes back.
      const jsType = type === "text/javascript" || type === "application/javascript";
      const jsonType = type.includes("json") || anyText || jsType;
      const xmlType = type === "" || type.includes("xml") || type === "text/html" || anyText;
      if (!jsonType && !xmlType) {
        res.cancel();
        throw new RelayError(415, "Not a feed content type");
      }
      const list = codings(res.encoding);
      if (!list) {
        res.cancel();
        throw new RelayError(502, "Unsupported content encoding");
      }
      const body = new TextDecoder().decode(decode(await readCapped(res, maxBytes), list, maxBytes));
      if (jsonType && /^\s*[{[]/.test(body) && isJson(body)) return { body, json: true };
      const wrapped = jsType ? body.trim().match(/^[A-Za-z_$][\w$]*\(([^]*)\);?$/)?.[1] : undefined;
      if (wrapped !== undefined && /^\s*[{[]/.test(wrapped) && isJson(wrapped)) return { body: wrapped, json: true };
      if (xmlType && FEED_ROOT.test(body.slice(0, 2000))) return { body, json: false };
      throw new RelayError(422, "Not a feed or a status data file");
    }
  } catch (err) {
    if (err instanceof RelayError) throw err;
    if (signal.aborted) throw new RelayError(504, "Feed took too long");
    throw new RelayError(502, "Could not reach the feed");
  }
}
