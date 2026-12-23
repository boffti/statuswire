// The /api app, shared by both runtimes (worker.ts on Cloudflare, node.ts in Docker). In Open mode it answers only
// /api/health: no account routes are mounted and accounts.ts, Better Auth and the database code are never imported.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Mode } from "./config.ts";
import { LIMITS, limitAddress } from "./limits.ts";
import { errorFields, log } from "./log.ts";

// Cloudflare's rate limit binding (`ratelimits` in the two wrangler.jsonc files). Node has none.
type RateLimit = { limit: (o: { key: string }) => Promise<{ success: boolean }> };
type Loaded = { app: { fetch: (req: Request, env?: object) => Response | Promise<Response> } };

export function buildApp({ mode, load }: { mode: Mode; load?: () => Promise<Loaded> }) {
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    await next();
    // API answers are about one person: never cached, never framed, never sniffed.
    c.header("cache-control", "no-store");
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "strict-origin-when-cross-origin");
  });

  // The flood limit, before anything that costs a database call. A weak first layer: each running copy of the Worker
  // checks its own count and Cloudflare brings them together in the background, so a flood spread over several
  // connections can pass it. The exact limits are the ones in limits.ts. A copy without the binding, Docker included,
  // has only those.
  app.use("/api/*", async (c, next) => {
    const flood = (c.env as { API_LIMIT?: RateLimit } | undefined)?.API_LIMIT;
    if (flood && !(await flood.limit({ key: limitAddress(c.req.header("x-sw-client-ip") || "unknown") })).success) {
      c.header("retry-after", "60");
      return c.json({ error: "too_many_requests", retryAfter: 60 }, 429);
    }
    await next();
  });

  // No route needs a big body. One that says it is too big (Content-Length) is refused before any of it is read; one
  // sent without a length is read only up to the limit.
  app.use("/api/*", bodyLimit({ maxSize: LIMITS.requestBodyBytes, onError: (c) => c.json({ error: "too_large" }, 413) }));


  app.onError((e, c) => {
    const requestId = c.req.header("x-sw-request-id") ?? null;
    log("error", "request_failed", { requestId, method: c.req.method, path: c.req.path, ...errorFields(e) });
    return c.json({ error: "server_error", requestId }, 500);
  });

  app.get("/api/health", (c) => c.json({ ok: true, mode }));

  if (mode === "open" || !load) {
    app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
    return app;
  }

  let loading: Promise<Loaded> | undefined;
  app.all("/api/*", async (c) => {
    loading ??= load().catch((e) => {
      loading = undefined; // try again on the next request, after the operator fixes the setting
      throw e;
    });
    return (await loading).app.fetch(c.req.raw, c.env as object | undefined);
  });
  return app;
}
