// Relay for status feeds whose servers don't let browsers read them (no CORS header), and for feeds a person pasted in.
// Fetches on request, keeps a successful body for a minute, stores nothing else. The safety rules live in ./relay.ts,
// the limits in ./limit.ts.
import type { NextRequest } from "next/server";
import { clientKey, Window } from "./limit.ts";
import { RelayError, relayFetch, type Fetched } from "./relay.ts";

const MINUTE = 60_000;
// A wall refreshes every two minutes and a catalogue of ~120 feeds goes through here, so a big wall plus a manual refresh
// fits under the client limit. The host limit counts real upstream fetches only (cache hits don't reach the vendor).
const perClient = new Window(240, MINUTE); // requests per client per minute
const perHost = new Window(30, MINUTE); // upstream fetches per feed host per minute, redirect hops included
const overall = new Window(600, MINUTE); // upstream fetches per minute in total: the backstop when client identity is weak

// ponytail: in-process cache and request coalescing, per instance like the limits. The CDN's s-maxage does the same job
// in front of us when there is one; this keeps a self-hosted copy from fetching the same feed once per viewer.
const TTL = MINUTE;
const MAX_CACHED_BYTES = 32_000_000;
const cache = new Map<string, Fetched & { at: number }>();
const inflight = new Map<string, Promise<Fetched>>();
let cachedBytes = 0;

function remember(key: string, got: Fetched) {
  const old = cache.get(key);
  if (old) cachedBytes -= old.body.length;
  cache.delete(key);
  cache.set(key, { ...got, at: Date.now() });
  cachedBytes += got.body.length;
  for (const [k, v] of cache) {
    if (cachedBytes <= MAX_CACHED_BYTES) break;
    cache.delete(k);
    cachedBytes -= v.body.length;
  }
}

function beforeHop(url: URL) {
  const wait = overall.take("all") || perHost.take(url.hostname);
  if (wait) throw new RelayError(429, `Too many requests to ${url.hostname} right now; try again in ${wait}s`, wait);
}

async function read(raw: string): Promise<Fetched> {
  const hit = cache.get(raw);
  if (hit && Date.now() - hit.at < TTL) return hit;
  let pending = inflight.get(raw);
  if (!pending) {
    pending = relayFetch(raw, { beforeHop })
      .then((got) => (remember(raw, got), got))
      .finally(() => inflight.delete(raw));
    inflight.set(raw, pending);
  }
  return pending;
}

function refuse(err: RelayError) {
  const headers: Record<string, string> = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (err.retryAfter) headers["retry-after"] = String(err.retryAfter);
  return new Response(err.message, { status: err.status, headers });
}

export async function GET(request: NextRequest) {
  const wait = perClient.take(clientKey(request.headers));
  if (wait) return refuse(new RelayError(429, `Too many requests; try again in ${wait}s`, wait));
  const raw = request.nextUrl.searchParams.get("url");
  if (!raw) return refuse(new RelayError(400, "Missing ?url="));

  try {
    const { body, json } = await read(raw);
    return new Response(body, {
      headers: {
        "content-type": json ? "application/json; charset=utf-8" : "application/xml; charset=utf-8",
        "cache-control": "public, s-maxage=60, stale-while-revalidate=120",
        // Someone else's bytes served from our origin: never let a browser render them as a page.
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    return refuse(err instanceof RelayError ? err : new RelayError(502, "Fetch failed"));
  }
}
