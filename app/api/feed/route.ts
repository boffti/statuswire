// Relay for status feeds whose servers don't let browsers read them (no CORS header), and for feeds a person pasted in.
// Fetches on request, keeps a successful body for a minute, stores nothing else. The safety rules live in ./relay.ts,
// the limits in ./limit.ts.
import type { NextRequest } from "next/server";
import { clientKey, Window } from "./limit.ts";
import { checkTarget, RelayError, relayFetch, type Fetched } from "./relay.ts";

const MINUTE = 60_000;
// A wall refreshes every two minutes and a catalogue of ~120 feeds goes through here, so a big wall plus a manual refresh
// fits under the client limits. Upstream fetches (cache misses, each redirect hop counted) are what the vendor sees, so
// those are counted per client and per feed host, with a shared ceiling per host above any one client's share.
const perClient = new Window(240, MINUTE); // requests per client per minute, cache hits included
const perClientMiss = new Window(120, MINUTE); // upstream fetches per client per minute, any host
const perClientHost = new Window(30, MINUTE); // upstream fetches per client per feed host per minute
const perHost = new Window(300, MINUTE); // upstream fetches per feed host per minute, all clients: protects the vendor
const overall = new Window(600, MINUTE); // upstream fetches per minute in total: the backstop
const MAX_ACTIVE = 32; // upstream fetches in flight at once; each can hold a few MB (wire bytes, decoded bytes, text)
// What still holds a door open: with no proxy in front (or RELAY_CLIENT_IP_HEADER unset behind one), a sender can forge
// x-forwarded-for and be a new client on every request. The per-client limits then don't bind it, and it can spend a feed
// host's shared 300 or the overall 600 for the rest of the minute, during which everyone else's cache misses get 429 (cache
// hits still answer). The limits keep the vendor and this server safe; they don't keep a forging sender from being a
// nuisance. The fix is deployment, not code: put a proxy in front and set RELAY_CLIENT_IP_HEADER (see ./limit.ts).

// ponytail: in-process cache and request coalescing, per instance like the limits. The CDN's s-maxage does the same job
// in front of us when there is one; this keeps a self-hosted copy from fetching the same feed once per viewer.
// ponytail: sizes are counted in UTF-16 code units plus a flat overhead per entry, not measured; a non-Latin-1 body can
// take up to twice its count in the heap. Fine at these caps; measure if the caps grow.
const TTL = MINUTE;
const MAX_CACHED_BYTES = 32_000_000;
const MAX_ENTRIES = 500; // the overall limit allows ~600 fresh entries a minute, so this is rarely the binding cap
const ENTRY_OVERHEAD = 256;
type Entry = Fetched & { at: number; size: number };
const cache = new Map<string, Entry>(); // in insertion order, which is also `at` order
const inflight = new Map<string, Promise<Fetched>>();
let cachedBytes = 0;
let active = 0;

function forget(key: string) {
  const old = cache.get(key);
  if (!old) return;
  cache.delete(key);
  cachedBytes -= old.size;
}

function remember(key: string, got: Fetched) {
  forget(key);
  const now = Date.now();
  // Expired entries sit at the front: drop them, and the oldest live ones while the table is full.
  for (const [k, v] of cache) {
    if (now - v.at < TTL && cache.size < MAX_ENTRIES) break;
    forget(k);
  }
  const size = key.length + got.body.length + ENTRY_OVERHEAD;
  if (size > MAX_CACHED_BYTES) return;
  cache.set(key, { ...got, at: now, size });
  cachedBytes += size;
  for (const k of cache.keys()) {
    if (cachedBytes <= MAX_CACHED_BYTES) break;
    forget(k);
  }
}

// Limit keys use the host without a trailing dot: "status.example.com." is the same feed host as "status.example.com".
function beforeHop(client: string, url: URL) {
  const host = url.hostname.replace(/\.$/, "");
  const wait =
    perClientHost.take(`${client} ${host}`) || perClientMiss.take(client) || perHost.take(host) || overall.take("all");
  if (wait) throw new RelayError(429, `Too many requests to ${host} right now; try again in ${wait}s`, wait);
}

async function read(url: URL, client: string): Promise<Fetched> {
  const key = url.href; // checkTarget's normalised form: no fragment, no default port, lower-case host
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit;
  if (hit) forget(key);
  let pending = inflight.get(key);
  if (!pending) {
    if (active >= MAX_ACTIVE) throw new RelayError(503, "The relay is busy; try again in a few seconds", 2);
    active++;
    pending = relayFetch(key, { beforeHop: (u) => beforeHop(client, u) })
      .then((got) => (remember(key, got), got))
      .finally(() => {
        active--;
        inflight.delete(key);
      });
    inflight.set(key, pending);
  }
  return pending;
}

function refuse(err: RelayError) {
  const headers: Record<string, string> = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (err.retryAfter) headers["retry-after"] = String(err.retryAfter);
  return new Response(err.message, { status: err.status, headers });
}

export async function GET(request: NextRequest) {
  const client = clientKey(request.headers);
  const wait = perClient.take(client);
  if (wait) return refuse(new RelayError(429, `Too many requests; try again in ${wait}s`, wait));
  const raw = request.nextUrl.searchParams.get("url");
  if (!raw) return refuse(new RelayError(400, "Missing ?url="));

  try {
    const { body, json } = await read(checkTarget(raw), client);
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
