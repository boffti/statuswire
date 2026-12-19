// The accounts database, one schema for D1 and for the SQLite file. Better Auth's tables are generated into
// auth-schema.ts (see server/auth.cli.ts); the tables below are statuswire's own.
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export * from "./auth-schema.ts";

// Counters for limits.ts. `key` is a kind and an HMAC of the address or IP, never the address itself.
export const limitCounter = sqliteTable("limit_counter", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull(),
});
