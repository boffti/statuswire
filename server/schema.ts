// The accounts database, one schema for D1 and for the SQLite file. Better Auth's tables are generated into
// auth-schema.ts (see server/auth.cli.ts); the tables below are statuswire's own.
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { Saved } from "../lib/walls.ts";
import { organization } from "./auth-schema.ts";

export * from "./auth-schema.ts";

// Counters for limits.ts. `key` is a kind and an HMAC of the address or IP, never the address itself.
export const limitCounter = sqliteTable("limit_counter", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull(),
});

// An organization's walls (organizations.ts). `contents` is what the wall page keeps for a wall in the browser, checked
// in wall-routes.ts. `version` goes up by one with each save, so that a save can say which one it started from. Nothing
// says who made or changed a wall.
export const wall = sqliteTable(
  "wall",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contents: text("contents", { mode: "json" }).$type<Saved>().notNull(),
    version: integer("version").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("wall_organizationId_idx").on(table.organizationId)],
);

// The requests that made walls, each by the random id its page gave it. Asked again after a lost answer, a request gets
// the wall it made the first time, also when a colleague has changed that wall or deleted it since. So a row outlives
// its wall, and goes with the organization, or once there are LIMITS.wallRequests newer ones. A page
// that had no answer while its organization made that many walls would make its own a second time. It can be deleted.
export const wallRequest = sqliteTable(
  "wall_request",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    wallId: text("wall_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.id] })],
);
