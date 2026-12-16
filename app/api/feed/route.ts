// Relay for status feeds whose servers don't allow browsers to read them (no CORS header).
// Stateless: fetches on request, caches ~60s at the edge, stores nothing.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;

// Block loopback, private, link-local and other internal ranges so this can't reach a private network.
function isPrivate(ip: string): boolean {
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http(s) URLs");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (!ips.length || ips.some(isPrivate)) throw new Error("Host not allowed");
  // ponytail: DNS is checked, then fetch resolves again (rebinding window). Pin the IP with a custom dispatcher if this matters.
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("Feed too large");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url");
  if (!raw) return new Response("Missing ?url=", { status: 400 });

  try {
    let url = new URL(raw);
    let res: Response | undefined;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(url);
      res = await fetch(url, {
        redirect: "manual",
        headers: { "user-agent": "statuswire/0.1 (+status feed reader)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.1" },
        signal: AbortSignal.timeout(8000),
      });
      const next = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && next) {
        url = new URL(next, url);
        continue;
      }
      break;
    }
    if (!res || !res.ok) return new Response(`Upstream returned ${res?.status ?? "no response"}`, { status: 502 });

    const body = await readCapped(res);
    // Only pass through things that look like feeds, so this isn't a general-purpose proxy.
    // Feeds, and the JSON data files some status pages publish in place of one.
    const json = /^\s*[{[]/.test(body) && /json|text\/plain/.test(res.headers.get("content-type") ?? "");
    if (!json && !/<(rss|feed|rdf:RDF)[\s>]/i.test(body.slice(0, 2000))) {
      return new Response("Not a feed or a status data file", { status: 422 });
    }
    return new Response(body, {
      headers: {
        "content-type": json ? "application/json; charset=utf-8" : "application/xml; charset=utf-8",
        "cache-control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Fetch failed", { status: 400 });
  }
}
