// Starting up on one runtime (RUNTIME=node or worker): Open mode loads no account code, a weak secret stops the
// server, and Turnstile gates sign-in emails when it has keys. The Turnstile cases call Cloudflare with its published
// test keys and dummy token (no account, nothing about anyone).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { turnstilePassed } from "../../server/turnstile.ts";
import { ASK, askEnds, behindProxy, call, codeFor, events, freshIp, mailCount, portOffset, relayTurnstile, type Runtime, scratch, SECRET, seen, type Server, signIn, start, until } from "./harness.ts";

const runtime = (process.env.RUNTIME ?? "node") as Runtime;
const port = (runtime === "node" ? 3650 : 3670) + portOffset;
const root = new URL("../..", import.meta.url).pathname;
const running: Server[] = [];
after(() => Promise.all(running.map((s) => s.stop())));

const TURNSTILE = { site: "1x00000000000000000000AA", pass: "1x0000000000000000000000000000000AA", fail: "2x0000000000000000000000000000000AA", token: "XXXX.DUMMY.TOKEN.XXXX" };

describe(`start-up on ${runtime}`, () => {
  test("Open mode mounts no account routes and loads no account code", async () => {
    const env: Record<string, string> = { MODE: "open" };
    const seen = join(scratch, `${runtime}-modules.txt`);
    rmSync(seen, { force: true });
    // Node: every module the server loads is written down. (No secret is set: Open mode needs none.)
    if (runtime === "node") Object.assign(env, { NODE_OPTIONS: `--import ${join(root, "test/accounts/module-log.ts")}`, MODULE_LOG: seen });
    const s = await start(runtime, "mode-open", port, env);
    running.push(s);
    assert.deepEqual((await call(s, "/api/health")).body, { ok: true, mode: "open" });
    for (const path of ["/api/me", "/api/auth/get-session", "/api/sign-in/options", "/api/openapi.json"]) assert.equal((await call(s, path)).status, 404, path);
    assert.equal((await call(s, ASK, { body: { email: "a@example.com" } })).status, 404);
    if (runtime === "node") {
      const loaded = readFileSync(seen, "utf8");
      assert.match(loaded, /server\/app\.ts/, "the log saw the server start");
      assert.doesNotMatch(loaded, /better-auth|drizzle|better-sqlite3|nodemailer|aws4fetch|server\/(accounts|auth|schema|organizations|organization-routes|wall-routes)\.ts/);
    }
  });

  if (runtime === "node") {
    for (const [why, secret] of [
      ["missing", undefined],
      ["shorter than 32 characters", "too-short"],
      ["the published example", "better-auth-secret-12345678901234567890"],
    ] as const)
      test(`a secret that is ${why} stops the server`, () => {
        const env: NodeJS.ProcessEnv = { ...process.env, MODE: "accounts", BASE_URL: `http://localhost:${3699 + portOffset}`, PORT: String(3699 + portOffset), DB_FILE: join(scratch, "never.db"), BETTER_AUTH_SECRET: secret };
        const r = spawnSync(process.execPath, ["server/node.ts"], { cwd: root, env, encoding: "utf8", timeout: 20_000 });
        assert.equal(r.status, 1);
        assert.match(r.stderr, /BETTER_AUTH_SECRET/);
      });
  } else {
    test("a short secret makes every account request fail, and says why in the log", async () => {
      const s = await start(runtime, "weak-secret", port + 2, { MODE: "accounts", BETTER_AUTH_SECRET: "too-short" });
      running.push(s);
      const r = await call(s, "/api/me");
      assert.equal(r.status, 500);
      assert.deepEqual(Object.keys(r.body).sort(), ["error", "requestId"]);
      await new Promise((r) => setTimeout(r, 500)); // wrangler passes the log line on a moment later
      assert.ok(events(s).some((e) => e.event === "request_failed" && /BETTER_AUTH_SECRET/.test(String(e.error))));
    });

    // With no secret, every request that gets as far as the account code answers 500. So a 429 here was given before
    // that code, and the database behind it, were touched.
    test("a flood from one address is refused before the database is touched", async () => {
      const s = await start(runtime, "flood", port + 14, { MODE: "accounts" });
      running.push(s);
      // Each request also claims another address in the server's own header, which the Worker overwrites.
      let claims = 0;
      const from = (ip: string) => fetch(`${s.base}/api/me`, { headers: { "x-test-ip": ip, "x-test-flood": "1", "x-sw-client-ip": `192.0.2.${++claims}` } });
      // The name server/app.ts looks for, in the two settings files that are deployed: a misspelt one means no limit.
      for (const f of ["wrangler.jsonc", "server/wrangler.jsonc"]) assert.match(readFileSync(join(root, f), "utf8"), /^ *"ratelimits": \[\{ "name": "API_LIMIT"/m, f);
      const seen: Response[] = [];
      // 45 is over twice the test's limit of 20, so one of two windows passes it wherever the minute turns.
      for (let i = 0; i < 45; i++) seen.push(await from(`2001:db8:77:1:${(i + 1).toString(16)}::1`)); // one /64
      assert.equal(seen[0].status, 500);
      const refused = seen.find((r) => r.status === 429);
      assert.ok(refused, "the flood is refused");
      assert.deepEqual(await refused.json(), { error: "too_many_requests", retryAfter: 60 });
      assert.equal(refused.headers.get("retry-after"), "60");
      assert.equal(refused.headers.get("cache-control"), "no-store");
      assert.equal((await from("2001:db8:77:2::1")).status, 500, "someone else is not refused");
    });

    // The hosted wall's first deploy, or a secret or database gone wrong later: the wall's pages are static files that
    // never run the Worker, so a visitor still gets them; only /api/* fails, and /api/health still answers.
    for (const [why, vars, migrate] of [
      ["no secret", { MODE: "accounts", SIGNUP: "closed" }, true],
      ["a database with no tables", { MODE: "accounts", SIGNUP: "closed", BETTER_AUTH_SECRET: SECRET }, false],
    ] as const)
      test(`with ${why}, the wall still works and /api/* answers 500`, async () => {
        const s = await start(runtime, `broken-${migrate ? "secret" : "db"}`, port + 6, vars, { migrate });
        try {
          for (const path of ["/", "/walls", "/catalog", "/map", "/activity", "/alerts", "/sign-in"]) {
            const r = await fetch(`${s.base}${path}`);
            assert.equal(r.status, 200, path);
            assert.match(r.headers.get("content-type") ?? "", /text\/html/, path);
            assert.match(await r.text(), /statuswire/, path);
          }
          assert.deepEqual((await call(s, "/api/health")).body, { ok: true, mode: "accounts" });
          for (const path of ["/api/me", "/api/sign-in/options"]) {
            const r = await call(s, path);
            assert.equal(r.status, 500, path);
            assert.deepEqual(Object.keys(r.body).sort(), ["error", "requestId"], path);
          }
        } finally {
          await s.stop();
        }
      });
  }

  test("Turnstile: no token, no email; a passing token, an email", async (t) => {
    const vars: Record<string, string> = {};
    if (behindProxy && runtime === "worker") {
      const relay = await relayTurnstile(port + 5);
      t.after(relay.stop);
      vars.STUB_URL = relay.url;
    }
    const s = await start(runtime, "turnstile", port + 4, { ...vars, MODE: "accounts", BETTER_AUTH_SECRET: SECRET, SIGNUP: "open", TURNSTILE_SITE_KEY: TURNSTILE.site, TURNSTILE_SECRET_KEY: TURNSTILE.pass });
    running.push(s);
    assert.equal((await call(s, "/api/sign-in/options")).body.turnstileSiteKey, TURNSTILE.site);
    const without = await call(s, ASK, { body: { email: "robot@example.com" }, ip: freshIp() });
    assert.equal(without.status, 403);
    const res = await fetch(`${s.base}${ASK}`, {
      method: "POST",
      headers: { origin: s.base, "content-type": "application/json", "x-captcha-response": TURNSTILE.token, "x-test-ip": freshIp() },
      body: JSON.stringify({ email: "human@example.com" }),
    });
    assert.equal(res.status, 200);
    await codeFor(s, "human@example.com");
    assert.equal(mailCount(s, "robot@example.com"), 0);
    assert.equal(mailCount(s, "human@example.com"), 1);
  });

  test("open sign-up, budget spent: people with an account still get codes, a new address gets the same answer and no email", async () => {
    const s = await start(runtime, "budget-open", port + 6, { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, SIGNUP: "open", EMAIL_DAILY_BUDGET: "2" });
    running.push(s);
    await signIn(s, "member@example.com"); // email 1 of 2
    assert.equal((await call(s, ASK, { body: { email: "first-new@example.com" }, ip: freshIp() })).status, 200); // 2 of 2
    await codeFor(s, "first-new@example.com"); // sent after the answer
    const known = await call(s, ASK, { body: { email: "member@example.com" }, ip: freshIp() });
    const unknown = await call(s, ASK, { body: { email: "newcomer@example.com" }, ip: freshIp() });
    assert.equal(known.status, 200);
    assert.deepEqual(seen(unknown), seen(known));
    await codeFor(s, "member@example.com", 1);
    await until(() => events(s).some((e) => e.event === "sign_in_email_skipped"));
    assert.equal(mailCount(s, "member@example.com"), 2);
    assert.equal(mailCount(s, "newcomer@example.com"), 0);
    assert.ok(events(s).some((e) => e.event === "email_budget_reached"));
  });

  test("the daily budget: a malformed address costs nothing, and past the ceiling even people with an account get no email", async () => {
    // Budget 2, so the ceiling is 6 (three times the budget).
    const s = await start(runtime, "budget-ceiling", port + 10, { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, SIGNUP: "open", EMAIL_DAILY_BUDGET: "2" });
    running.push(s);
    // Malformed addresses are refused at once and take nothing from the budget...
    for (const email of ["not-an-email", "x@", "a@b@c"]) assert.equal((await call(s, ASK, { body: { email }, ip: freshIp() })).status, 400, email);
    // ...so it is still whole for two new people, who then have accounts.
    const people = ["ceiling-a@example.com", "ceiling-b@example.com"];
    for (const p of people) await signIn(s, p);
    // The budget is spent. People with an account still get codes, up to the ceiling, and no further.
    const ended = askEnds(s);
    for (let i = 0; i < 3; i++) for (const p of people) assert.equal((await call(s, ASK, { body: { email: p }, ip: freshIp() })).status, 200);
    await until(() => askEnds(s) >= ended + 6);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(mailCount(s, people[0]) + mailCount(s, people[1]), 6, "2 within the budget, then 4 more to people with an account");
    assert.ok(events(s).some((e) => e.event === "email_ceiling_reached"));
  });

  test("the answer takes as long for an address with an account as for one without", async () => {
    const s = await start(runtime, "timing", port + 12, { MODE: "accounts", BETTER_AUTH_SECRET: SECRET });
    running.push(s);
    const known = Array.from({ length: 30 }, (_, i) => `timing-member${i}@example.com`);
    const insert = s.db().prepare("insert into user (id, name, email, email_verified) values (?, '', ?, 1)");
    for (const email of known) insert.run(crypto.randomUUID(), email);
    const ask = async (email: string) => {
      const t = performance.now();
      assert.equal((await call(s, ASK, { body: { email }, ip: freshIp() })).status, 200);
      return performance.now() - t;
    };
    for (let i = 0; i < 5; i++) await ask(`timing-warm${i}@example.com`);
    const withAccount: number[] = [];
    const without: number[] = [];
    for (const [i, email] of known.entries()) {
      withAccount.push(await ask(email));
      without.push(await ask(`timing-nobody${i}@example.com`));
    }
    // One request per address, told apart by whether it took longer than the midpoint of the two medians. A guess is
    // right about 30 times in 60; a difference in work before the answer makes it right far more often (or far less).
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const split = (median(withAccount) + median(without)) / 2;
    const right = withAccount.filter((t) => t > split).length + without.filter((t) => t <= split).length;
    const detail = `${right} of 60 told apart; medians ${median(withAccount).toFixed(2)} ms with an account, ${median(without).toFixed(2)} ms without`;
    console.log(`timing on ${runtime}: ${detail}`);
    assert.ok(Math.abs(right - 30) <= 12, detail);
  });

  if (runtime === "node")
    test("behind a proxy: the right-most X-Forwarded-For entry is the visitor, and an https BASE_URL gets HSTS", async () => {
      const base = `https://localhost:${port + 8}`;
      const s = await start(runtime, "proxy", port + 8, { MODE: "accounts", BETTER_AUTH_SECRET: SECRET, BASE_URL: base, CLIENT_IP_HEADER: "x-forwarded-for" });
      running.push(s);
      // One visitor behind a proxy at 203.0.113.9, putting a new made-up address first each time.
      const codes = [];
      for (let i = 0; i < 21; i++) {
        const r = await fetch(`${s.base}${ASK}`, {
          method: "POST",
          headers: { origin: base, "content-type": "application/json", "x-forwarded-for": `198.51.100.${i + 1}, 203.0.113.9` },
          body: JSON.stringify({ email: `xff${i}@example.com` }),
        });
        codes.push(r.status);
      }
      assert.deepEqual(codes, [...Array(20).fill(200), 429]);
      const page = await fetch(`${s.base}/`);
      assert.equal(page.headers.get("strict-transport-security"), "max-age=31536000");
      assert.equal((await fetch(`${s.base}/api/health`)).headers.get("strict-transport-security"), "max-age=31536000");
      // Built files have a hash in their name and are kept for a year; a missing one is not.
      const file = /\/_next\/static\/[^"\\ ]+\.css/.exec(await page.text())?.[0];
      assert.match((await fetch(`${s.base}${file}`)).headers.get("cache-control") ?? "", /immutable/);
      const missing = await fetch(`${s.base}/_next/static/missing.css`);
      assert.equal(missing.status, 404);
      assert.doesNotMatch(missing.headers.get("cache-control") ?? "", /immutable/);
    });

  test("Turnstile: a failing answer from Cloudflare is a no", { skip: runtime !== "node" && "same code as on Node" }, async () => {
    assert.equal(await turnstilePassed(TURNSTILE.fail, TURNSTILE.token), false);
    assert.equal(await turnstilePassed(TURNSTILE.pass, TURNSTILE.token), true);
  });
});
