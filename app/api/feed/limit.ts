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
      if (this.hits.size >= this.maxKeys) this.sweep(now);
      w = { n: 0, reset: now + this.ms };
      this.hits.delete(key);
      this.hits.set(key, w); // re-inserted, so the Map stays in window-start order
    }
    if (w.n >= this.limit) return Math.max(1, Math.ceil((w.reset - now) / 1000));
    w.n++;
    return 0;
  }

  // Memory stays bounded however many keys arrive: drop finished windows, then the oldest if still full.
  private sweep(now: number) {
    for (const [k, w] of this.hits) if (now >= w.reset) this.hits.delete(k);
    for (const k of this.hits.keys()) {
      if (this.hits.size < this.maxKeys) break;
      this.hits.delete(k);
    }
  }
}

// Who is asking. Next.js does not hand a route handler the socket address; it only fills in x-forwarded-for when the
// request arrived without one. So:
// - Behind a proxy that overwrites a client-address header, set RELAY_CLIENT_IP_HEADER to it (cf-connecting-ip on
//   Cloudflare, fly-client-ip on Fly, x-real-ip on a typical nginx). That value can't be forged by the client.
// - Unset, we take the last x-forwarded-for entry: the address the nearest proxy saw, or with no proxy at all, the socket
//   address Next.js filled in. A client talking to `next start` directly can forge this header, so the per-client limit is
//   then advisory; the per-host and overall limits in the route still hold because they don't depend on who is asking.
export function clientKey(headers: Headers, trusted = process.env.RELAY_CLIENT_IP_HEADER): string {
  const ip = (trusted ? headers.get(trusted) : headers.get("x-forwarded-for"))?.split(",").at(-1)?.trim() ?? "";
  if (ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) return ip.slice(7);
  if (isIP(ip) !== 6) return ip || "unknown";
  // One IPv6 subscriber usually holds a whole /64, so count the /64, not the address they can rotate through.
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  return [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t].slice(0, 4).join(":") + "::/64";
}
