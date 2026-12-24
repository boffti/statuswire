// Passes a request for /feeds/<path> to the feed service at FEEDS_URL and streams its answer back. Read when the server
// runs, so one image works with a feed service and without one.
//
// The rules, each covered by forward.check.ts:
// - The destination is fixed: FEEDS_URL's host and port. A request chooses only a path of plain segments and a query.
// - Request headers are an allowlist. No cookies. Authorization goes on only for one alert's own addresses, the four the
//   feed service reads it on, and only when it has the shape of an alert's key.
// - The visitor's address comes from the header the install's own proxy sets (RELAY_CLIENT_IP_HEADER), never from
//   anything else the visitor sent.
// - Bodies are capped, the whole exchange has a deadline, and a redirect is handed back, not followed.
// Nothing is logged, stored or cached here.
import { request as httpRequest, type IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";

const PREFIX = "/feeds";
const MAX_BODY = 64 * 1024; // the largest the feed service takes, on /mcp
const DEADLINE = 30_000; // adding an alert sends its test message first, which can take 16 seconds

// What the feed service or its MCP library reads. Everything else stays here, cookies and forwarding headers included.
const PASSED = /^(accept|content-type|if-none-match|if-modified-since|last-event-id|origin|access-control-request-(method|headers)|mcp-[a-z0-9-]+)$/;
// The connection's own headers (RFC 9110, 7.6.1), and two that are the wall's to set: a cookie, and whether browsers
// must use https for this host, which is for the proxy to say.
const KEPT_BACK = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "set-cookie", "strict-transport-security"]);

const ONE_ALERT = /^\/v1\/alerts\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(\/test)?$/;
function alertKey(method: string, path: string, sent: string | null): string | undefined {
  const at = ONE_ALERT.exec(path);
  if (!at || !(at[2] ? method === "POST" : ["GET", "PATCH", "DELETE"].includes(method))) return undefined;
  return sent && /^Bearer [A-Za-z0-9_-]{20,100}$/.test(sent) ? sent : undefined;
}

// The path under /feeds: letters, digits, dot, dash and underscore between single slashes, which is every address the
// feed service has. Nothing encoded, no dot segments and no empty ones, so what is checked here is what is asked for.
function under(pathname: string): string | undefined {
  const path = pathname.startsWith(`${PREFIX}/`) ? pathname.slice(PREFIX.length) : "";
  return /^(\/[A-Za-z0-9._-]+)+$/.test(path) && !/\/\.{1,2}(\/|$)/.test(path) ? path : undefined;
}

const say = (status: number, text: string) =>
  new Response(text, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" } });

class TooLarge extends Error {}
async function capped(request: Request, signal: AbortSignal): Promise<Buffer | undefined> {
  if (!request.body) return undefined;
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw new TooLarge();
  const reader = request.body.getReader();
  const stop = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return Buffer.concat(parts);
      size += value.byteLength;
      if (size > MAX_BODY) {
        stop();
        throw new TooLarge();
      }
      parts.push(value);
    }
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

type Env = { FEEDS_URL?: string; WALL_URL?: string; RELAY_CLIENT_IP_HEADER?: string };

export async function forward(request: Request, env: Env = process.env as Env, deadline = DEADLINE): Promise<Response> {
  if (!env.FEEDS_URL) return say(404, "This copy of statuswire has no feed service");
  const asked = new URL(request.url);
  const path = under(asked.pathname);
  if (!path) return say(404, "Not found");

  const headers: Record<string, string> = {};
  for (const [name, value] of request.headers) if (PASSED.test(name)) headers[name] = value;
  const key = alertKey(request.method, path, request.headers.get("authorization"));
  if (key) headers.authorization = key;
  // The feed service writes full addresses into its answers, so it is told the public one: WALL_URL, or without it the
  // host the visitor used. It trusts these because compose.yaml sets its CLIENT_IP_HEADER to x-real-ip.
  const home = env.WALL_URL && URL.canParse(env.WALL_URL) ? new URL(env.WALL_URL) : undefined;
  headers.host = home?.host ?? request.headers.get("host") ?? asked.host;
  headers["x-forwarded-proto"] = home?.protocol === "https:" ? "https" : "http";
  headers["x-forwarded-prefix"] = PREFIX;
  // The right-most entry is the one the nearest proxy added. With no such header set, none is sent and the feed service
  // counts everyone together: a guess from headers a visitor can write would be worse than one shared count.
  const ip = env.RELAY_CLIENT_IP_HEADER ? request.headers.get(env.RELAY_CLIENT_IP_HEADER)?.split(",").at(-1)?.trim() : undefined;
  if (ip && isIP(ip)) headers["x-real-ip"] = ip;

  const timeout = AbortSignal.timeout(deadline);
  const signal = AbortSignal.any([request.signal, timeout]);
  try {
    const body = await capped(request, signal);
    if (body) headers["content-length"] = String(body.length);
    // node:http and not fetch: fetch sets its own Host, unpacks bodies and follows Next's caching rules.
    const res = await new Promise<IncomingMessage>((ok, no) => {
      const to = new URL(env.FEEDS_URL!);
      httpRequest({ protocol: to.protocol, hostname: to.hostname.replace(/^\[|\]$/g, ""), port: to.port, method: request.method, path: path + asked.search, headers, signal, agent: false }, ok)
        .on("error", no)
        .end(body);
    });
    const listed = new Set((res.headers.connection ?? "").toLowerCase().split(",").map((s) => s.trim()));
    const out = new Headers();
    for (let i = 0; i < res.rawHeaders.length; i += 2) {
      const name = res.rawHeaders[i].toLowerCase();
      if (!KEPT_BACK.has(name) && !listed.has(name)) out.append(name, res.rawHeaders[i + 1]);
    }
    const status = res.statusCode ?? 502;
    const bare = request.method === "HEAD" || status === 204 || status === 304;
    if (bare) res.resume();
    return new Response(bare ? null : (Readable.toWeb(res) as ReadableStream), { status, headers: out });
  } catch (e) {
    if (e instanceof TooLarge) return say(413, "That is more than the feed service takes");
    return timeout.aborted ? say(504, "The feed service did not answer in time") : say(502, "The feed service could not be reached");
  }
}
