// Rate limits for the feed relay: fixed-window counters held in this process.
//
// ponytail: per-instance. Each server process (each serverless instance, each container replica) counts on its own, so N
// instances allow N times the limit, and a cold start forgets everything. Once the hosting target is chosen, move the
// counters to the platform's shared store: a Cloudflare Durable Object or the Workers Rate Limiting binding on Cloudflare,
// Redis/Upstash (INCR + EXPIRE per key) anywhere else. The `take` contract below stays the same.
// ponytail: fixed windows let a client spend up to twice the limit across a window boundary; switch to a sliding
// window or token bucket if that burst ever matters.
import { isIP } from "node:net";

export class Window {
  private hits = new Map<string, { n: number; reset: number }>();
  limit: number;
  ms: number;
  maxKeys: number;
  constructor(limit: number, ms: number, maxKeys = 10_000) {
    this.limit = limit;
    this.ms = ms;
    this.maxKeys = maxKeys;
  }

  // Count one hit for `key`. Returns 0 when allowed, otherwise the whole seconds until the window resets (for Retry-After).
  take(key: string, now = Date.now()): number {
    let w = this.hits.get(key);
    if (!w || now >= w.reset) {
      this.hits.delete(key);
      if (this.hits.size >= this.maxKeys) this.sweep(now);
      w = { n: 0, reset: now + this.ms };
      this.hits.set(key, w); // re-inserted, so the Map stays in window-start order
    }
    if (w.n >= this.limit) return Math.max(1, Math.ceil((w.reset - now) / 1000));
    w.n++;
    return 0;
  }

  // Memory stays bounded however many keys arrive. Every window is the same length and the Map is in window-start order,
  // so finished windows sit at the front: drop from the front until the first live one, then the oldest while still full.
  // Each key is dropped at most once, so a full table of live keys costs one deletion per new key, not a scan.
  private sweep(now: number) {
    for (const [k, w] of this.hits) {
      if (now < w.reset && this.hits.size < this.maxKeys) break;
      this.hits.delete(k);
    }
  }
}

// An IPv6 address as eight 16-bit numbers, with a dotted IPv4 tail (::ffff:1.2.3.4) folded into the last two.
function groups6(ip: string): number[] {
  let s = ip.toLowerCase().replace(/%.*$/, "");
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    s = s.slice(0, v4.index) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  return [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t].map((g) => parseInt(g, 16) || 0);
}

// Who is asking. Next.js does not hand a route handler the socket address; it only fills in x-forwarded-for when the
// request arrived without one. So:
// - Behind a proxy that overwrites a client-address header, set RELAY_CLIENT_IP_HEADER to it (cf-connecting-ip on
//   Cloudflare, fly-client-ip on Fly, x-real-ip on a typical nginx). The client can't forge that value only if the origin
//   is reachable solely through that proxy: if `next start` also answers on a public address, anyone can send the header
//   straight to it. Firewall the origin to the proxy's addresses (or use a tunnel) when you set this.
// - Unset, we take the last x-forwarded-for entry: the address the nearest proxy saw, or with no proxy at all, the socket
//   address Next.js filled in. A client talking to `next start` directly can forge this header, so every per-client
//   limit in the route is then advisory. The route's shared limits (per feed host, overall, concurrency) still hold because
//   they don't depend on who is asking, but a forging sender can spend them; see the route.
export function clientKey(headers: Headers, trusted = process.env.RELAY_CLIENT_IP_HEADER): string {
  const ip = (trusted ? headers.get(trusted) : headers.get("x-forwarded-for"))?.split(",").at(-1)?.trim() ?? "";
  if (isIP(ip) !== 6) return ip || "unknown";
  const g = groups6(ip);
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) forms are an IPv4 client: count that address.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  // One IPv6 subscriber is usually handed a /56 (some get a /48, some a /64), so count the /56, not the addresses they
  // can rotate through inside it.
  return [g[0], g[1], g[2], g[3] & 0xff00].map((x) => x.toString(16)).join(":") + "::/56";
}
