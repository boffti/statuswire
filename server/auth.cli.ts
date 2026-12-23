// For Better Auth's CLI only: `pnpm accounts:schema` reads the plugins from here and writes server/auth-schema.ts.
// The values are placeholders; nothing runs with them.
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { createAuth } from "./auth.ts";
import { makeCounters } from "./counters.ts";
import type { DB } from "./store.ts";

const db = drizzle(new Database(":memory:")) as unknown as DB;
const secret = "x".repeat(32);
export const auth = createAuth({
  store: { db, atomic: async () => [] },
  cfg: { mode: "accounts", baseURL: "http://localhost", origin: "http://localhost", secret, signUp: "closed", mail: { kind: "console" }, emailsPerDay: 1, emailCeiling: 3 },
  send: async () => {},
  bg: () => {},
  counters: makeCounters(db, secret),
});
