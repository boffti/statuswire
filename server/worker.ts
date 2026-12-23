// Cloudflare entry, for Owner and Accounts modes: server/wrangler.jsonc for a copy of your own, the root wrangler.jsonc
// for the hosted wall. The wall's files are served as static assets before this runs; only /api/* reaches it. Open mode
// needs no Worker: deploy the files alone (drop "main" and the database from the config).
import { waitUntil } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import type { SQL } from "drizzle-orm";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import { buildApp } from "./app.ts";
import { readConfig, readMode, type Env } from "./config.ts";
import * as schema from "./schema.ts";
import type { DB } from "./store.ts";

// The parts of Cloudflare's D1 binding used here.
type D1 = {
  prepare: (sql: string) => { bind: (...values: unknown[]) => unknown };
  batch: (statements: unknown[]) => Promise<{ meta: { changes: number } }[]>;
};
type WorkerEnv = Env & { DB: D1 };

let app: ReturnType<typeof buildApp> | undefined;

const worker = {
  async fetch(req: Request, env: WorkerEnv) {
    app ??= buildApp({
      mode: readMode(env),
      load: async () => {
        // A missing or weak secret stops here, on every request, until it is fixed (a Worker has no start step).
        const cfg = readConfig(env);
        const d1 = drizzle(env.DB as never, { schema });
        const db = d1 as unknown as DB;
        const { makeAccounts } = await import("./accounts.ts");
        const accounts = await makeAccounts({
          // A D1 batch runs as one transaction. Built on D1 directly: Drizzle's batch does not take raw SQL statements.
          store: {
            db,
            atomic: async (statements: SQL[]) => {
              const dialect = new SQLiteAsyncDialect();
              const done = await env.DB.batch(statements.map((s) => dialect.sqlToQuery(s)).map((q) => env.DB.prepare(q.sql).bind(...q.params)));
              return done.map((r) => r.meta.changes);
            },
          },
          cfg,
          bg: waitUntil,
        });
        await accounts.printSetupCode();
        return accounts;
      },
    });
    // The client's IP is Cloudflare's CF-Connecting-IP. Whatever the client sent as x-sw-client-ip is replaced.
    const headers = new Headers(req.headers);
    headers.set("x-sw-client-ip", req.headers.get("cf-connecting-ip") ?? "");
    headers.set("x-sw-request-id", req.headers.get("cf-ray") ?? crypto.randomUUID());
    return app.fetch(new Request(req, { headers }), env);
  },
};

export default worker;
