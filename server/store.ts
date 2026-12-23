// The database, as each runtime hands it to the shared code: D1 on Cloudflare, a SQLite file through better-sqlite3 in
// Node. Both are typed as the async flavour; Drizzle's better-sqlite3 queries can be awaited the same way.
import type { SQL } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "./schema.ts";

export type DB = BaseSQLiteDatabase<"async", unknown, typeof schema>;

export type Store = {
  db: DB;
  // Run statements all together or not at all: a D1 batch, or a SQLite transaction. Returns how many rows each one
  // changed, 0 for a statement whose conditions did not hold.
  atomic: (statements: SQL[]) => Promise<number[]>;
};
