// Test only: starts the accounts server on either runtime, reads its log (where the console mail sender prints sign-in
// links), reaches into its database to move time, and makes requests as a chosen visitor.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, setGlobalProxyFromEnv } from "node:http";
import { join } from "node:path";
import Database from "better-sqlite3";

export type Runtime = "node" | "worker";
export type Server = {
  base: string;
  logPath: string;
  stop: () => Promise<void>;
  log: () => string;
  db: () => Database.Database;
};

const root = new URL("../..", import.meta.url).pathname;
export const scratch = process.env.TEST_SCRATCH || join(root, ".test-accounts");

// Added to every port the suites use, so two checkouts can run them at the same time: TEST_PORT_OFFSET=200. Each file
// has its own ports for each runtime, the sign-in stub's included, so RUNTIME=node and RUNTIME=worker can run at once.
export const portOffset = Number(process.env.TEST_PORT_OFFSET ?? 0);

// Where the internet is reached only through a proxy (a cloud coding session), Node uses it only when told to: here for
// this process, and through the variable for the servers it starts. The Worker's local runtime cannot use one at all.
export const behindProxy = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);
if (behindProxy) {
  process.env.NODE_USE_ENV_PROXY = "1";
  setGlobalProxyFromEnv();
}

// Passes the Worker's Turnstile check on to Cloudflare from this process, which can use the proxy. Give its address as
// STUB_URL. Cloudflare still gives the answer.
export async function relayTurnstile(port: number): Promise<{ url: string; stop: () => void }> {
  const relay = createServer(async (req, res) => {
    if (req.url !== "/turnstile/siteverify") return void res.writeHead(404).end();
    let body = "";
    for await (const chunk of req) body += chunk;
    const answer = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
    res.writeHead(answer?.status ?? 502, { "content-type": "application/json" }).end(answer ? await answer.text() : "");
  });
  await new Promise<void>((resolve) => relay.listen(port, "localhost", resolve));
  return { url: `http://localhost:${port}`, stop: () => void relay.close() };
}

// A new one each run: a fixed secret in the repo would be public, and the server refuses public secrets.
export const SECRET = randomBytes(32).toString("base64");

async function waitFor(base: string, child: ChildProcess, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`server exited with ${child.exitCode}`);
    const ok = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server at ${base} did not start`);
}

function stopper(child: ChildProcess) {
  return () =>
    new Promise<void>((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000);
    });
}

// opts.migrate false (Worker only): a database with no tables, as a first deploy has before its migrations run.
export async function start(runtime: Runtime, name: string, port: number, vars: Record<string, string>, opts: { migrate?: boolean } = {}): Promise<Server> {
  const dir = join(scratch, `${runtime}-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const logPath = join(dir, "server.log");
  const out = createWriteStream(logPath);
  const base = `http://localhost:${port}`;
  const all = { BASE_URL: base, ...vars };
  let child: ChildProcess;
  let dbFile: () => string;

  if (runtime === "node") {
    const file = join(dir, "statuswire.db");
    child = spawn(process.execPath, ["--import", "./test/accounts/node-preload.ts", "server/node.ts"], {
      cwd: root,
      // x-test-ip unless the test sets CLIENT_IP_HEADER itself.
      env: { ...process.env, CLIENT_IP_HEADER: "x-test-ip", ...all, PORT: String(port), DB_FILE: file },
    });
    dbFile = () => file;
  } else {
    const wrangler = join(root, "node_modules/.bin/wrangler");
    const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" };
    const config = "test/accounts/wrangler.test.jsonc";
    const migrate = opts.migrate === false ? { status: 0, stderr: "", stdout: "" } : spawnSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", dir, "-c", config], { cwd: root, env, encoding: "utf8" });
    if (migrate.status !== 0) throw new Error(`migrations failed: ${migrate.stderr || migrate.stdout}`);
    const flags = Object.entries(all).flatMap(([k, v]) => ["--var", `${k}:${v}`]);
    child = spawn(
      wrangler,
      ["dev", "-c", config, "--port", String(port), "--inspector-port", String(port + 1000), "--ip", "localhost", "--persist-to", dir, "--show-interactive-dev-session=false", ...flags],
      { cwd: root, env },
    );
    dbFile = () => {
      const d = join(dir, "v3/d1/miniflare-D1DatabaseObject");
      const f = readdirSync(d).find((n) => n.endsWith(".sqlite"));
      if (!f) throw new Error("no local D1 file");
      return join(d, f);
    };
  }
  // Two pipes share one file, so neither may end it: the first to finish would, and the other would write after the end.
  child.stdout?.pipe(out, { end: false });
  child.stderr?.pipe(out, { end: false });
  child.once("close", () => out.end());
  await waitFor(base, child);
  let handle: Database.Database | undefined;
  return {
    base,
    logPath,
    stop: async () => {
      handle?.close();
      await stopper(child)();
    },
    log: () => (existsSync(logPath) ? readFileSync(logPath, "utf8") : ""),
    db: () => (handle ??= new Database(dbFile())),
  };
}

// The JSON lines the server logged, newest last.
export function events(s: Server): Record<string, unknown>[] {
  return s
    .log()
    .split("\n")
    // Wrangler colours its lines; strip that and anything before the JSON.
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""))
    .map((l) => l.slice(l.indexOf("{")))
    .flatMap((l) => {
      try {
        const o = JSON.parse(l);
        return o && typeof o === "object" && "event" in o ? [o] : [];
      } catch {
        return [];
      }
    });
}

// What `find` picks out of the newest email to this address, once there are more than `after` of them.
async function mailed(s: Server, email: string, after: number, find: RegExp): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const mails = events(s).filter((e) => e.event === "mail_console" && e.to === email);
    const m = mails.length > after && find.exec(String(mails[mails.length - 1].text));
    if (m) return m[1];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no email with ${find} for ${email}`);
}
// The secret in an invitation's link, and the code in a sign-in email: six digits on a line of their own.
export const mailFor = async (s: Server, email: string, after = 0) => decodeURIComponent(await mailed(s, email, after, /#token=([^\s]+)/));
export const codeFor = (s: Server, email: string, after = 0) => mailed(s, email, after, /^(\d{6})$/m);

export const mailCount = (s: Server, email: string) => events(s).filter((e) => e.event === "mail_console" && e.to === email).length;

// The log line that ends each asking for a sign-in email, written after the answer: skipped, handed to the mail
// sender, or failed.
export const askEnded = (e: Record<string, unknown>) => ["sign_in_email_skipped", "sign_in_email_queued", "sign_in_email_failed"].includes(String(e.event));
export const askEnds = (s: Server) => events(s).filter(askEnded).length;

// Waits until check() is true, up to ms; returns whether it became true. For work the server does after answering.
export async function until(check: () => boolean, ms = 6000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return true;
}

let ipSeq = 0;
export const freshIp = () => `10.9.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

// cookie: the session it set, if any. ask: the ticket it set, which a sign-in code works with.
export type Reply = { status: number; body: Record<string, unknown>; cookie: string | null; ask: string | null; headers: Headers };

// A request as one visitor: a fixed IP, an optional session cookie, and this site's Origin unless told otherwise.
export async function call(
  s: Server,
  path: string,
  o: { body?: unknown; cookie?: string | null; ip?: string; origin?: string | null; type?: string; method?: string; captcha?: string } = {},
): Promise<Reply> {
  const headers: Record<string, string> = { "x-test-ip": o.ip ?? "10.0.0.1" };
  if (o.captcha) headers["x-captcha-response"] = o.captcha;
  const method = o.method ?? (o.body === undefined ? "GET" : "POST");
  if (method !== "GET") {
    if (o.origin !== null) headers.origin = o.origin ?? s.base;
    headers["content-type"] = o.type ?? "application/json";
  }
  if (o.cookie) headers.cookie = o.cookie;
  const res = await fetch(s.base + path, { method, headers, body: o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body), redirect: "manual" });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {}
  const set = (name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(";")[0] ?? null;
  return { status: res.status, body, cookie: set("__Host-sw_session"), ask: set("__Host-sw_ask"), headers: res.headers };
}

export const ASK = "/api/sign-in/code";
export const CHECK = "/api/sign-in/code/check";

// Asked for a code as one browser: the ticket it now holds, and the code, once the email has gone. cookie: what the
// browser held before.
export type Asked = { ask: string; code: string };
export async function askFor(s: Server, email: string, o: { ip?: string; cookie?: string; path?: string } = {}): Promise<Asked> {
  const before = mailCount(s, email);
  const r = await call(s, o.path ?? ASK, { body: o.path ? {} : { email }, ip: o.ip ?? freshIp(), cookie: o.cookie });
  if (r.status !== 200 || !r.ask) throw new Error(`sign-in email refused: ${r.status} ${JSON.stringify(r.body)}`);
  return { ask: r.ask, code: await codeFor(s, email, before) };
}
// Types a code in, in the browser that holds that ticket. cookie: the session it has, if any.
export const enter = (s: Server, { ask, code }: { ask: string | null; code: string }, o: { next?: string; cookie?: string; ip?: string } = {}) =>
  call(s, CHECK, { body: { code, ...(o.next !== undefined && { next: o.next }) }, cookie: [ask, o.cookie].filter(Boolean).join("; "), ip: o.ip ?? freshIp() });
// A code that is not this one.
export const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

// Ask for a code and type it in, as a person would: returns the session cookie and where the server says to go next.
export async function signInTo(s: Server, email: string, next?: string, ip = freshIp()): Promise<{ cookie: string; next: string }> {
  const used = await enter(s, await askFor(s, email, { ip }), { next, ip });
  if (used.status !== 200 || !used.cookie) throw new Error(`code refused: ${used.status} ${JSON.stringify(used.body)}`);
  return { cookie: used.cookie, next: String(used.body.next) };
}

export const signIn = async (s: Server, email: string, ip = freshIp()) => (await signInTo(s, email, undefined, ip)).cookie;

// Everything a visitor can see of an answer: status, headers (but the date) and body. A ticket is random, so only its
// length is compared.
export const seen = (r: Reply) => ({
  status: r.status,
  headers: [...r.headers].filter(([k]) => k !== "date").map(([k, v]) => [k, v.replace(/(__Host-sw_ask=)([\w-]*)/, (_, name, ticket) => `${name}<${ticket.length}>`)]),
  body: r.body,
});

// The log lines written after `from` characters, for checking what one request wrote.
export const logSince = (s: Server, from: number) => s.log().slice(from);
