// Node entry, for Docker and any plain Node host: serves the static wall from out/ (made by `pnpm build:static`) and
// /api/* from app.ts, with a SQLite file as the database. Run: node server/node.ts
// In Owner and Accounts modes it checks its settings and opens the database before it listens, and exits on a problem.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { SQL } from "drizzle-orm";
import { Hono } from "hono";
import { buildApp } from "./app.ts";
import { ConfigError, readConfig, readMode } from "./config.ts";
import { errorFields, log } from "./log.ts";

const env = process.env;
const root = env.STATIC_DIR || "out";
const port = Number(env.PORT || 3000);

// Work that runs after a request has been answered (sending an email, the rest of asking for one). A failure is
// logged, and on SIGTERM or SIGINT the server stops taking requests and waits for this work, up to 10 seconds.
const pending = new Set<Promise<unknown>>();
function bg(p: Promise<unknown>) {
  const task: Promise<unknown> = p.catch((e) => log("error", "background_failed", errorFields(e))).finally(() => pending.delete(task));
  pending.add(task);
}
async function drain() {
  const until = Date.now() + 10_000;
  while (pending.size && Date.now() < until) await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, until - Date.now()))]);
}

async function loadAccounts() {
  const cfg = readConfig(env);
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
  const schema = await import("./schema.ts");
  const file = env.DB_FILE || "data/statuswire.db";
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  // SQLite leaves foreign keys off unless asked; deleting a user relies on them to remove sessions and memberships.
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("journal_mode = WAL");
  const orm = drizzle(sqlite, { schema });
  migrate(orm, { migrationsFolder: new URL("./migrations", import.meta.url).pathname });
  const { makeAccounts } = await import("./accounts.ts");
  const { smtp } = await import("./smtp.ts");
  const atomic = async (statements: SQL[]) => orm.transaction((tx) => statements.map((s) => tx.run(s).changes));
  const accounts = await makeAccounts({ store: { db: orm as never, atomic }, cfg, smtp, bg });
  await accounts.printSetupCode();
  return accounts;
}

async function main() {
  const mode = readMode(env);
  let api: ReturnType<typeof buildApp>;
  if (mode === "open") api = buildApp({ mode });
  else {
    const accounts = await loadAccounts();
    api = buildApp({ mode, load: async () => accounts });
  }

  // CLIENT_IP_HEADER: behind a reverse proxy, the header it puts the visitor's address in (for example x-real-ip). It
  // must be one the proxy sets itself, replacing whatever the visitor sent. If the header is a list (X-Forwarded-For),
  // the right-most entry is used: the one the nearest proxy added. Entries further left came from the visitor.
  // Without it the address of the connection is used, which behind a proxy is the proxy's.
  const ipHeader = env.CLIENT_IP_HEADER?.toLowerCase();
  const server = new Hono<{ Bindings: { incoming: { socket: { remoteAddress?: string } } } }>();
  // The same headers public/_headers gives every file on Cloudflare. Strict-Transport-Security only when the install
  // is reached over https (BASE_URL); there it covers the API too.
  const https = env.BASE_URL?.trim().startsWith("https://");
  server.use("*", async (c, next) => {
    await next();
    if (https) c.header("strict-transport-security", "max-age=31536000");
  });
  server.all("/api/*", (c) => {
    const headers = new Headers(c.req.raw.headers);
    const listed = ipHeader ? c.req.header(ipHeader)?.split(",").at(-1)?.trim() : undefined;
    headers.set("x-sw-client-ip", listed || c.env.incoming.socket.remoteAddress || "");
    headers.set("x-sw-request-id", crypto.randomUUID());
    return api.fetch(new Request(c.req.raw, { headers, duplex: "half" } as RequestInit));
  });
  server.use("*", async (c, next) => {
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "strict-origin-when-cross-origin");
    c.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
    if (/^\/embed(\/|\.html)?$/.test(c.req.path)) c.header("content-security-policy", "frame-ancestors *");
    else c.header("x-frame-options", "DENY");
    // Only a file that is there: a browser would keep a 404 for the year too.
    if (c.res.ok && c.req.path.startsWith("/_next/static/")) c.header("cache-control", "public, max-age=31536000, immutable");
  });
  server.get("*", serveStatic({ root }));
  server.get("*", serveStatic({ root, rewriteRequestPath: (p) => `${p.replace(/\/$/, "") || "/index"}.html` }));
  server.get("*", serveStatic({ root, path: "404.html", onFound: (_, c) => void c.status(404) }));

  const http = serve({ fetch: server.fetch, port }, () => log("info", "listening", { port, mode }));
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.once(signal, async () => {
      http.close();
      await drain();
      process.exit(0);
    });
}

main().catch((e) => {
  if (e instanceof ConfigError) console.error(e.message);
  else log("error", "start_failed", errorFields(e));
  process.exit(1);
});
