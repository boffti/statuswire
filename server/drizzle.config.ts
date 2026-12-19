// drizzle-kit writes the SQL migrations in server/migrations from schema.ts. Wrangler applies them to D1; the Node
// server applies them to its SQLite file when it starts.
const config = { dialect: "sqlite", schema: "./server/schema.ts", out: "./server/migrations" };
export default config;
