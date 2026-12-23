// Counters for every limit in limits.ts, in one table. Keys are kept as an HMAC of the address or IP with the install's
// secret, so the table holds no email address or IP in readable form.
// ponytail: fixed windows. Up to twice a limit can get through across the edge of two windows; a sliding window would
// stop that if it ever matters.
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { LIMITS, type Rule } from "./limits.ts";
import { errorFields, log } from "./log.ts";
import { invitation, limitCounter, session, verification } from "./schema.ts";
import type { DB } from "./store.ts";

// window: the start of the window it was counted in, which unhit() needs.
export type Hit = { allowed: boolean; count: number; retryAfter: number; window: number };

export function makeCounters(db: DB, secret: string) {
  const keyMaterial = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

  async function key(kind: string, value: string) {
    const mac = await crypto.subtle.sign("HMAC", await keyMaterial, new TextEncoder().encode(`${kind}:${value}`));
    return `${kind}:${btoa(String.fromCharCode(...new Uint8Array(mac))).slice(0, 32)}`;
  }

  // When this process (or Worker instance) last swept. Its first hit sweeps, then one hit at most every sweepSeconds.
  let swept = 0;

  // One atomic statement: start a new window, or add one to the current one, and read the result back.
  async function hit(k: string, rule: Rule): Promise<Hit> {
    const now = Math.floor(Date.now() / 1000);
    if (now - swept >= LIMITS.sweepSeconds) {
      swept = now;
      await sweep().catch((e) => log("error", "sweep_failed", errorFields(e)));
    }
    const start = now - (now % rule.window);
    const rows = await db
      .insert(limitCounter)
      .values({ key: k, windowStart: start, count: 1 })
      .onConflictDoUpdate({
        target: limitCounter.key,
        set: {
          count: sql`CASE WHEN ${limitCounter.windowStart} = ${start} THEN ${limitCounter.count} + 1 ELSE 1 END`,
          windowStart: start,
        },
      })
      .returning({ count: limitCounter.count });
    const count = rows[0]?.count ?? 1;
    return { allowed: count <= rule.max, count, retryAfter: start + rule.window - now, window: start };
  }

  // Take back one hit, for something counted that did not happen after all. If the next window has begun since, there
  // is nothing left to take it from, and the new window's count is not touched.
  async function unhit(k: string, { window }: Pick<Hit, "window">) {
    await db
      .update(limitCounter)
      .set({ count: sql`${limitCounter.count} - 1` })
      .where(and(eq(limitCounter.key, k), eq(limitCounter.windowStart, window), gt(limitCounter.count, 0)));
  }

  // Count one more, with no window that ends and starts the count over: for tries at one sign-in code, which lives
  // minutes. The time it started is kept only so that sweep() can tell when the row is old.
  async function tally(k: string): Promise<number> {
    const rows = await db
      .insert(limitCounter)
      .values({ key: k, windowStart: Math.floor(Date.now() / 1000), count: 1 })
      .onConflictDoUpdate({ target: limitCounter.key, set: { count: sql`${limitCounter.count} + 1` } })
      .returning({ count: limitCounter.count });
    return rows[0].count;
  }

  // What has run out is dead weight: counter windows older than two days, and expired sign-in codes, setup codes,
  // Google and GitHub sign-in states (Better Auth writes one for every start of a sign-in, signed in or not),
  // sessions and invitations. Run from hit(), so every limited request can clear them, and nothing has to be scheduled.
  async function sweep() {
    const now = Date.now();
    await db.delete(limitCounter).where(lt(limitCounter.windowStart, Math.floor(now / 1000) - 2 * 24 * 60 * 60));
    await db.delete(verification).where(lt(verification.expiresAt, new Date(now)));
    await db.delete(session).where(lt(session.expiresAt, new Date(now)));
    await db.delete(invitation).where(lt(invitation.expiresAt, new Date(now)));
  }

  return { key, hit, unhit, tally };
}

export type Counters = ReturnType<typeof makeCounters>;
