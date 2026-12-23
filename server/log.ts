// Structured logs: one JSON object per line on stdout or stderr. On Cloudflare they land in Workers Logs, in Docker in
// `docker logs`. No third-party error service. Fields hold ids and event names, never email addresses or tokens,
// except from the console mail sender (MAIL=console), which prints whole emails and is allowed only on localhost.
import { ConfigError } from "./config.ts";

export type Level = "info" | "warn" | "error";

export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  // `message` is the column the Workers Logs list shows, so it repeats the event's name and nothing else: no code,
  // address or token. (The auth library's lines carry their own, already cleaned in auth.ts.)
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, message: event, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

// What is logged about an error: its name and code, never its message or stack. A failed query's message holds the
// query's parameters (addresses, tokens), and a mail server's answer can hold the address it was sent to. The one
// exception is a settings problem (ConfigError), whose message is written by config.ts and names only settings.
export function errorFields(e: unknown) {
  if (!(e instanceof Error)) return { name: typeof e };
  const cause = e.cause as { code?: unknown } | undefined;
  const code = (e as { code?: unknown }).code ?? cause?.code;
  return {
    name: e.name,
    ...(code !== undefined && { code: String(code).slice(0, 60) }),
    ...(e instanceof ConfigError && { error: e.message }),
  };
}
