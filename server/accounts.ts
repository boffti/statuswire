// Everything that needs a database and Better Auth. Imported only outside Open mode (see app.ts), so an Open install
// never loads it.
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { and, eq, gt, like, sql } from "drizzle-orm";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { cleanOrgName, createAuth, forgetPerson, hasRole, pendingAdmin } from "./auth.ts";
import type { Config } from "./config.ts";
import { makeCounters, type Hit } from "./counters.ts";
import { LIMITS, type Rule } from "./limits.ts";
import { errorFields, log } from "./log.ts";
import { returnTo } from "./return-to.ts";
import { makeSender, type SmtpFactory } from "./mail.ts";
import { addOrganizationRoutes, Problem } from "./organization-routes.ts";
import { makeOrganizations } from "./organizations.ts";
import { account, session, user, verification } from "./schema.ts";
import type { Store } from "./store.ts";
import { turnstilePassed } from "./turnstile.ts";

const SESSION_COOKIE = "__Host-sw_session";
const CLEAR_COOKIE = `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`;
const setupCodeId = (hash: string) => `instance-setup:${hash}`;
const normalCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { "application/json": { schema } }, description });
const body = <T extends z.ZodType>(schema: T) => ({ body: { content: { "application/json": { schema } }, required: true } });
// The address check Better Auth's magic-link route makes, run first here so a malformed address is refused the same
// way whether or not it has an account, and costs nothing from the budget.
const EMAIL = z.email().max(254);
// Work done after the answer has gone, started at a random moment in the next quarter second. Put off, so that on
// Node (where SQLite calls do not yield) none of it runs before the answer is written; at a random moment, so that it
// does not land on whatever request comes next either, where it would slow that one instead.
const AFTER_ANSWER_MS = 250;
const afterAnswer = (work: () => Promise<void>) => new Promise<void>((r) => setTimeout(r, Math.random() * AFTER_ANSWER_MS)).then(work);

const routes = {
  options: createRoute({
    method: "get",
    path: "/api/sign-in/options",
    summary: "Ways to sign in on this install",
    responses: {
      200: json(z.object({ google: z.boolean(), github: z.boolean(), turnstileSiteKey: z.string().nullable(), signUp: z.enum(["open", "closed"]) }), "Sign-in options"),
    },
  }),
  confirmLink: createRoute({
    method: "post",
    path: "/api/sign-in/link",
    summary: "Use a sign-in link. Called by the page the emailed link opens, after a button press.",
    request: body(z.object({ token: z.string().min(1).max(200), next: z.string().max(2048).optional() })),
    responses: {
      200: json(
        z.object({ ok: z.literal(true), next: z.string() }),
        "Signed in; the session cookie is set. next is where to go: the welcome page the first time, then the page in the request's next if it is a path on this site, else the wall.",
      ),
      400: json(Problem, "The link is used up, expired or wrong"),
      429: json(Problem, "Too many tries from this address"),
    },
  }),
  afterProvider: createRoute({
    method: "get",
    path: "/api/sign-in/next",
    summary: "Where Google and GitHub sign-in come back to (their callbackURL). Sends the browser on, by the same rule as /api/sign-in/link.",
    request: { query: z.object({ next: z.string().max(2048).optional() }) },
    responses: { 302: { description: "To the welcome page, the page in next, the wall, or /sign-in when not signed in" } },
  }),
  orgName: createRoute({
    method: "post",
    path: "/api/organization/name",
    summary: "From the welcome page: rename the active organization ({name}) or keep its name ({skip: true}). Owner only. Either way the welcome page does not show again.",
    request: body(z.union([z.object({ name: z.string().max(1000) }).strict(), z.object({ skip: z.literal(true) }).strict()])),
    responses: {
      200: json(z.object({ ok: z.literal(true), name: z.string() }), "Saved"),
      400: json(Problem, "The name is empty, too long, or has control characters"),
      401: json(Problem, "Not signed in"),
      403: json(Problem, "Not the Owner of the active organization"),
    },
  }),
  setup: createRoute({
    method: "post",
    path: "/api/setup",
    summary: "Claim a new install with the setup code from the server log. Emails a sign-in link to the first instance admin.",
    request: body(z.object({ code: z.string().min(1).max(40), email: z.email().max(254) })),
    responses: {
      200: json(z.object({ ok: z.literal(true) }), "A sign-in link was sent"),
      403: json(Problem, "Wrong or expired code"),
      409: json(Problem, "This install already has an admin (already_set_up), or the address already has an account (account_exists)"),
      429: json(Problem, "Too many tries"),
    },
  }),
  me: createRoute({
    method: "get",
    path: "/api/me",
    summary: "The signed-in person, their organization and their role in it",
    responses: {
      200: json(
        z.object({
          user: z.object({ name: z.string(), email: z.string(), instanceAdmin: z.boolean(), memberSince: z.string() }),
          organization: z.object({ name: z.string(), role: z.string(), named: z.boolean() }).nullable(),
          signedInAt: z.string(),
          freshUntil: z.string(),
        }),
        "Signed in",
      ),
      401: json(Problem, "Not signed in"),
    },
  }),
  linkAddress: createRoute({
    method: "post",
    path: "/api/sign-in/link/address",
    summary: "Which address a sign-in link is for, so the page can show it before the button. Does not use the link up.",
    request: body(z.object({ token: z.string().min(1).max(200) })),
    responses: {
      200: json(z.object({ email: z.string() }), "The address the link signs in as"),
      400: json(Problem, "The link is used up, expired or wrong"),
      429: json(Problem, "Too many tries from this address"),
    },
  }),
  freshLink: createRoute({
    method: "post",
    path: "/api/account/fresh-link",
    summary: "Email the signed-in person a new sign-in link, for an action that needs a recent sign-in. Needs no Turnstile answer.",
    request: body(z.object({}).strict()),
    responses: {
      200: json(z.object({ ok: z.literal(true) }), "Asked for; the email goes out after the answer, as for the sign-in page"),
      401: json(Problem, "Not signed in"),
      429: json(Problem, "Too many sign-in emails for this address or from this IP"),
    },
  }),
  sessions: createRoute({
    method: "get",
    path: "/api/account/sessions",
    summary: "Where the signed-in person is signed in: dates only. The id cannot be used to sign in.",
    responses: {
      200: json(z.object({ sessions: z.array(z.object({ id: z.string(), signedInAt: z.string(), lastUsedAt: z.string(), current: z.boolean() })) }), "Sign-ins that have not run out, newest first. lastUsedAt is right to within a day."),
      401: json(Problem, "Not signed in"),
    },
  }),
  endSession: createRoute({
    method: "post",
    path: "/api/account/sessions/{id}/sign-out",
    summary: "Sign out one of the signed-in person's sessions",
    request: { params: z.object({ id: z.string().min(1).max(64) }), ...body(z.object({}).strict()) },
    responses: {
      200: json(z.object({ ok: z.literal(true) }), "Signed out. If it was this one, the session cookie is cleared."),
      401: json(Problem, "Not signed in"),
      404: json(Problem, "Not found, or not this person's"),
    },
  }),
  disconnect: createRoute({
    method: "post",
    path: "/api/account/providers/{provider}/disconnect",
    summary: "Disconnect Google or GitHub. The email link always works, so this never locks anyone out.",
    request: { params: z.object({ provider: z.enum(["google", "github"]) }), ...body(z.object({}).strict()) },
    responses: {
      200: json(z.object({ ok: z.literal(true) }), "Disconnected"),
      401: json(Problem, "Not signed in"),
      403: json(Problem, "Sign in again first: the sign-in is older than the limit"),
      404: json(Problem, "Not connected"),
    },
  }),
  deleteMe: createRoute({
    method: "post",
    path: "/api/account/delete",
    summary: "Delete the signed-in person and everything stored about them",
    request: body(z.object({}).strict()),
    responses: {
      200: json(z.object({ ok: z.literal(true) }), "Deleted; the session cookie is cleared"),
      401: json(Problem, "Not signed in"),
      403: json(Problem, "Sign in again first: the sign-in is older than the limit"),
      409: json(Problem, "Owner of an organization that has other members"),
    },
  }),
};

// The address limits count per. IPv4 addresses one by one; IPv6 by /64, since one home or server usually holds a whole
// /64 and could otherwise use a new address for each request.
export function limitAddress(raw: string): string {
  const a = raw.trim().replace(/%.*$/, "").replace(/^\[|\]$/g, "");
  if (!a.includes(":")) return a || "unknown";
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  const [head, tail] = a.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}

export async function makeAccounts({ store, cfg, smtp, bg }: { store: Store; cfg: Config; smtp?: SmtpFactory; bg: (p: Promise<unknown>) => void }) {
  const { db } = store;
  const counters = makeCounters(db, cfg.secret);
  const send = await makeSender(cfg.mail, smtp);
  const auth = createAuth({ store, cfg, send, bg, counters });
  const app = new OpenAPIHono();
  const orgs = makeOrganizations(store);

  const ip = (c: Context) => limitAddress(c.req.header("x-sw-client-ip") || "unknown");
  const tooMany = (c: Context, retryAfter: number) => {
    c.header("retry-after", String(retryAfter));
    return c.json({ error: "too_many_requests", retryAfter }, 429);
  };
  const limit = async (name: string, k: string, rule: Rule) => {
    const h = await counters.hit(k, rule);
    if (!h.allowed) log("warn", "limit_reached", { limit: name });
    return h;
  };

  // Asking for a sign-in email, counted per IP, then per address; the first stops the second.
  async function allowAsk(c: Context, email: string) {
    const h = await limit("signInEmailsPerIp", await counters.key("ip", ip(c)), LIMITS.signInEmailsPerIp);
    if (!h.allowed) return h;
    return limit("signInEmailsPerAddress", await counters.key("email", email), LIMITS.signInEmailsPerAddress);
  }

  const isFresh = (s: { session: { createdAt: Date | string } }) => Date.now() - new Date(s.session.createdAt).getTime() <= LIMITS.freshSignInSeconds * 1000;
  // SHA-256, base64url without padding: how Better Auth's magic link stores its token, and how invitations do.
  const hashToken = async (token: string) => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
    return btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  // The install's daily email budget and its ceiling, one count of the emails the install tries to send today. An
  // email may go while the budget lasts, or, once it is spent, to an address with an account (known), up to the
  // ceiling. Asking can then still reach the people already here, while strangers asking for new accounts stop at the
  // budget, and nothing at all goes out past the ceiling. A refused email is taken back off the count, so only emails
  // that are tried count.
  const day = { max: cfg.emailsPerDay, window: LIMITS.emailsPerDay.window };
  async function spend(known: boolean): Promise<{ go: true; hit: Hit } | { go: false; reason: "budget" | "ceiling"; retryAfter: number }> {
    const h = await counters.hit("day", day);
    if (h.allowed) return { go: true, hit: h };
    const reason = h.count > cfg.emailCeiling ? "ceiling" : known ? null : "budget";
    log("error", reason === "ceiling" ? "email_ceiling_reached" : "email_budget_reached", { max: reason === "ceiling" ? cfg.emailCeiling : cfg.emailsPerDay });
    if (!reason) return { go: true, hit: h };
    await counters.unhit("day", h);
    return { go: false, reason, retryAfter: h.retryAfter };
  }

  // An invitation email, counted against each of its limits: the sender's, the organization's, the address's, the part of
  // the day's budget invitations may use, and the budget itself (never past it). All of them or none: if one is
  // reached, what was counted is taken back. The sender is counted by address, not user id, so that deleting the account
  // and making it again does not start the count over. A daily budget under 4 leaves invitations no share at all.
  const inviteShare = { max: Math.floor(cfg.emailsPerDay * LIMITS.invitationsShareOfBudget), window: day.window };
  async function spendInvitation(sender: string, orgId: string, email: string) {
    const counted: [string, Hit][] = [];
    const giveBack = async () => {
      for (const [k, h] of counted) await counters.unhit(k, h);
    };
    for (const [name, k, rule] of [
      ["invitationsPerPerson", await counters.key("invite-person", sender.toLowerCase()), LIMITS.invitationsPerPerson],
      ["invitationsPerOrganization", await counters.key("invite-org", orgId), LIMITS.invitationsPerOrganization],
      ["invitationsPerAddress", await counters.key("invite-email", email), LIMITS.invitationsPerAddress],
      ["invitationsShareOfBudget", "day-invitations", inviteShare],
      ["emailsPerDay", "day", day],
    ] as [string, string, Rule][]) {
      const h = await limit(name, k, rule);
      counted.push([k, h]);
      if (!h.allowed) {
        await giveBack();
        return { ok: false as const, retryAfter: h.retryAfter };
      }
    }
    return { ok: true as const, giveBack };
  }

  // An address with an account, or the address the setup page is making the first instance admin.
  const hasAccount = async (email: string) =>
    !!(await db.query.user.findFirst({ where: eq(user.email, email), columns: { id: true } })) ||
    !!(await (await auth.$context).internalAdapter.findVerificationValue(pendingAdmin(email)));

  // Where a sign-in lands: the welcome page while the Owner has not named their organization (or skipped it), then the
  // page that sent them to sign in, if it is a path on this site, else the wall. Someone who is not the Owner of their
  // active organization never sees the welcome page.
  async function landing(userId: string, orgId: string | null | undefined, next: unknown) {
    const back = returnTo(next);
    const r = await orgs.enter(userId, orgId, "rename");
    if (r.ok && !r.org.named) return back ? `/welcome?next=${encodeURIComponent(back)}` : "/welcome";
    return back ?? "/";
  }

  const adminExists = async () => !!(await db.query.user.findFirst({ where: like(user.role, "%admin%"), columns: { id: true } }));

  // Cross-site requests: anything that changes state must come from this install's own pages, as JSON. A form or fetch
  // from another site has another Origin (or a form content type) and stops here.
  app.use("/api/*", async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
    const origin = c.req.header("origin");
    const type = c.req.header("content-type") ?? "";
    // The media type exactly, as Better Auth reads it: "application/jsonx" is not JSON here either.
    if (origin !== cfg.origin || type.split(";")[0].trim().toLowerCase() !== "application/json") {
      log("warn", "cross_site_refused", { path: c.req.path, origin: origin ?? null });
      return c.json({ error: "cross_site_request" }, 403);
    }
    return next();
  });

  app.openapi(routes.options, (c) =>
    c.json({ google: !!cfg.google, github: !!cfg.github, turnstileSiteKey: cfg.turnstile?.siteKey ?? null, signUp: cfg.signUp }, 200),
  );

  app.openapi(routes.confirmLink, async (c) => {
    const h = await limit("linkConfirmsPerIp", await counters.key("link", ip(c)), LIMITS.linkConfirmsPerIp);
    if (!h.allowed) return tooMany(c, h.retryAfter);
    const { token, next } = c.req.valid("json");
    const res = await auth.api.magicLinkVerify({
      query: { token, callbackURL: "/", errorCallbackURL: "/sign-in" },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    const to = new URL(res.headers.get("location") ?? "/sign-in?error=invalid", cfg.baseURL);
    const error = to.searchParams.get("error");
    if (error || res.status >= 400) {
      log("info", "sign_in_link_refused", { reason: error ?? String(res.status) });
      return c.json({ error: (error ?? "invalid").toLowerCase() }, 400);
    }
    const cookies = res.headers.getSetCookie();
    for (const cookie of cookies) c.header("set-cookie", cookie, { append: true });
    // The new session is in the cookie just set; read it back to know who this is.
    const session = cookies.find((k) => k.startsWith(`${SESSION_COOKIE}=`))?.split(";")[0];
    const s = session ? await auth.api.getSession({ headers: new Headers({ cookie: session }) }) : null;
    log("info", "signed_in", { method: "email-link" });
    return c.json({ ok: true as const, next: s ? await landing(s.user.id, s.session.activeOrganizationId as string | null, next) : "/" }, 200);
  });

  app.openapi(routes.afterProvider, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.redirect("/sign-in", 302);
    return c.redirect(await landing(s.user.id, s.session.activeOrganizationId as string | null, c.req.valid("query").next), 302);
  });

  app.openapi(routes.orgName, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    const r = await orgs.enter(s.user.id, s.session.activeOrganizationId as string | null | undefined, "rename");
    if (!r.ok) {
      log("warn", "organization_rename_refused", { userId: s.user.id });
      return c.json({ error: "owner_only" }, 403);
    }
    const input = c.req.valid("json");
    const name = "name" in input ? cleanOrgName(input.name) : r.org.name;
    if (!name) return c.json({ error: "invalid_name" }, 400);
    if (!(await r.org.rename(name)).ok) return c.json({ error: "owner_only" }, 403);
    log("info", "name" in input ? "organization_named" : "organization_name_kept", { organizationId: r.org.id });
    return c.json({ ok: true as const, name }, 200);
  });

  app.openapi(routes.setup, async (c) => {
    const { code, email } = c.req.valid("json");
    const tries = await limit("linkConfirmsPerIp", await counters.key("link", ip(c)), LIMITS.linkConfirmsPerIp);
    if (!tries.allowed) return tooMany(c, tries.retryAfter);
    if (await adminExists()) return c.json({ error: "already_set_up" }, 409);
    const ctx = await auth.$context;
    const found = await ctx.internalAdapter.findVerificationValue(setupCodeId(await counters.key("setup", normalCode(code))));
    if (!found || found.expiresAt < new Date()) {
      log("warn", "setup_code_refused");
      return c.json({ error: "wrong_code" }, 403);
    }
    // The admin role is given only when the account is made (auth.ts, user.create.before), so an address that already
    // has an account would get a link and no role.
    if (await db.query.user.findFirst({ where: sql`lower(${user.email}) = ${email.toLowerCase()}`, columns: { id: true } })) {
      log("info", "setup_refused", { reason: "account_exists" });
      return c.json({ error: "account_exists" }, 409);
    }
    const h = await allowAsk(c, email.toLowerCase());
    if (!h.allowed) return tooMany(c, h.retryAfter);
    // Counted, and past the budget as for a known address: this is the first admin, with the code from the log. The
    // ceiling still holds.
    const go = await spend(true);
    if (!go.go) return tooMany(c, go.retryAfter);
    await ctx.internalAdapter.deleteVerificationByIdentifier(pendingAdmin(email));
    await ctx.internalAdapter.createVerificationValue({ identifier: pendingAdmin(email), value: "pending", expiresAt: new Date(Date.now() + LIMITS.signInLinkSeconds * 1000) });
    await auth.api.signInMagicLink({ body: { email }, headers: c.req.raw.headers });
    log("info", "setup_link_sent");
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.me, async (c) => {
    const { headers, response: s } = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    for (const cookie of headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
    if (!s) return c.json({ error: "signed_out" }, 401);
    const r = await orgs.enter(s.user.id, s.session.activeOrganizationId as string | null | undefined, "open");
    const signedInAt = new Date(s.session.createdAt);
    return c.json(
      {
        user: { name: s.user.name, email: s.user.email, instanceAdmin: hasRole(s.user.role, "admin"), memberSince: new Date(s.user.createdAt).toISOString() },
        organization: r.ok ? { name: r.org.name, role: r.org.role, named: r.org.named } : null,
        signedInAt: signedInAt.toISOString(),
        freshUntil: new Date(signedInAt.getTime() + LIMITS.freshSignInSeconds * 1000).toISOString(),
      },
      200,
    );
  });

  app.openapi(routes.deleteMe, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    if (!isFresh(s)) return c.json({ error: "sign_in_again" }, 403);
    const userId = s.user.id;
    const email = s.user.email.toLowerCase();
    if (!(await forgetPerson(store, userId, email, await counters.key("email", email)))) return c.json({ error: "owner_of_shared_organization" }, 409);
    c.header("set-cookie", CLEAR_COOKIE);
    log("info", "account_deleted", { userId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.sessions, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    const rows = await db
      .select({ id: session.id, createdAt: session.createdAt, updatedAt: session.updatedAt })
      .from(session)
      .where(and(eq(session.userId, s.user.id), gt(session.expiresAt, new Date())))
      .orderBy(sql`${session.createdAt} DESC`);
    return c.json({ sessions: rows.map((r) => ({ id: r.id, signedInAt: r.createdAt.toISOString(), lastUsedAt: r.updatedAt.toISOString(), current: r.id === s.session.id })) }, 200);
  });

  app.openapi(routes.endSession, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    const { id } = c.req.valid("param");
    const [done] = await store.atomic([sql`DELETE FROM session WHERE id = ${id} AND user_id = ${s.user.id}`]);
    if (!done) return c.json({ error: "not_found" }, 404);
    if (id === s.session.id) c.header("set-cookie", CLEAR_COOKIE);
    log("info", "session_ended", { userId: s.user.id });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.disconnect, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    if (!isFresh(s)) return c.json({ error: "sign_in_again" }, 403);
    const { provider } = c.req.valid("param");
    const [done] = await store.atomic([sql`DELETE FROM ${account} WHERE provider_id = ${provider} AND user_id = ${s.user.id}`]);
    if (!done) return c.json({ error: "not_found" }, 404);
    log("info", "provider_disconnected", { userId: s.user.id, provider });
    return c.json({ ok: true as const }, 200);
  });

  if (cfg.mode === "accounts")
    addOrganizationRoutes(app, {
      orgs,
      baseURL: cfg.baseURL,
      person: async (c) => {
        const s = await auth.api.getSession({ headers: c.req.raw.headers });
        return s && { userId: s.user.id, email: s.user.email, sessionId: s.session.id, activeId: (s.session.activeOrganizationId as string | null | undefined) ?? null, fresh: isFresh(s) };
      },
      cleanEmail: (raw) => {
        const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
        return EMAIL.safeParse(email).success ? email : null;
      },
      hashToken,
      spendInvitation,
      limitLook: async (c) => limit("linkLookupsPerIp", await counters.key("invitation", ip(c)), LIMITS.linkLookupsPerIp),
      post: (to, message) =>
        bg(send(to, message).then(() => log("info", "mail_sent", { template: message.template }), (e) => log("error", "mail_failed", { template: message.template, ...errorFields(e) }))),
    });

  // The link page shows whose link it is before the button, so a link someone forwards (to sign the reader in to the
  // sender's account) says so. The token itself is the secret: without it this tells nothing.
  app.openapi(routes.linkAddress, async (c) => {
    const h = await limit("linkLookupsPerIp", await counters.key("lookup", ip(c)), LIMITS.linkLookupsPerIp);
    if (!h.allowed) return tooMany(c, h.retryAfter);
    // The same row Better Auth's magic link reads (storeToken "hashed": SHA-256, base64url without padding).
    const row = await db.query.verification.findFirst({ where: eq(verification.identifier, `magic-link:${await hashToken(c.req.valid("json").token)}`) });
    let email: unknown;
    try {
      email = row && row.expiresAt > new Date() ? (JSON.parse(row.value) as { email?: unknown }).email : undefined;
    } catch {
      email = undefined;
    }
    if (typeof email !== "string") return c.json({ error: "invalid_token" }, 400);
    return c.json({ email }, 200);
  });

  // The emailed link opens a page, never this path. Off in the auth config too; this keeps the answer a plain 404.
  app.get("/api/auth/magic-link/verify", (c) => c.json({ error: "not_found" }, 404));

  // Sign-in emails. The answer depends only on what the request itself says: the per-IP limit (429) first, so a
  // malformed address or a failed Turnstile check costs a try too and no IP makes the install call Cloudflare more
  // often than the limit; then a malformed address is refused (400), then Turnstile (when on), then the per-address
  // limit (429). The limits count the IP and the address as typed, known or not. Anything else gets this route's own answer, the same every time (status, headers, body), and goes
  // out before anything about the address is looked up. Then, after the answer: no email for an address with no
  // account when sign-up is closed, or past the budget or ceiling; otherwise the address, and only the address, goes on
  // to Better Auth. So neither the answer nor its timing tells anyone which addresses have accounts, and a name in the
  // request cannot name the account the link makes (the one asking need not be the one who reads the email).
  app.post("/api/auth/sign-in/magic-link", async (c) => {
    const perIp = await limit("signInEmailsPerIp", await counters.key("ip", ip(c)), LIMITS.signInEmailsPerIp);
    if (!perIp.allowed) return tooMany(c, perIp.retryAfter);
    const payload = (await c.req.json().catch(() => null)) as { email?: unknown } | null;
    const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!EMAIL.safeParse(email).success) return c.json({ error: "invalid_email" }, 400);
    if (cfg.turnstile && !(await turnstilePassed(cfg.turnstile.secretKey, c.req.header("x-captcha-response")))) return c.json({ error: "turnstile_failed" }, 403);
    const h = await limit("signInEmailsPerAddress", await counters.key("email", email), LIMITS.signInEmailsPerAddress);
    if (!h.allowed) return tooMany(c, h.retryAfter);
    queueLink(c, email);
    return c.json({ status: true }, 200);
  });

  // A new sign-in link for the signed-in person, for what needs a recent sign-in, once theirs is too old. No
  // Turnstile: the session already shows a person signed in. Counted like asking on the sign-in page, and the rest is
  // the same too.
  app.openapi(routes.freshLink, async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    const email = s.user.email.toLowerCase();
    const h = await allowAsk(c, email);
    if (!h.allowed) return tooMany(c, h.retryAfter);
    queueLink(c, email);
    return c.json({ ok: true as const }, 200);
  });

  // Hands the address to sendSignInLink, after the answer, as a request to Better Auth's own sign-in email path.
  function queueLink(c: Context, email: string) {
    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    bg(afterAnswer(() => sendSignInLink(new URL("/api/auth/sign-in/magic-link", c.req.url).href, headers, email)));
  }

  // The part of asking for a sign-in email that happens after the answer. It ends with one log line: the email was
  // skipped (and why), handed to the mail sender (mail_sent or mail_failed follows), or failed.
  async function sendSignInLink(url: string, headers: Headers, email: string) {
    let spent: Hit | undefined;
    try {
      const known = await hasAccount(email);
      // While sign-up is closed, an address with an invitation that works gets a link too, inside the budget only.
      if (!known && cfg.signUp === "closed" && !(cfg.mode === "accounts" && (await orgs.hasInvitation(email)))) return log("info", "sign_in_email_skipped", { reason: "no_account" });
      const go = await spend(known);
      if (!go.go) return log("info", "sign_in_email_skipped", { reason: go.reason });
      spent = go.hit;
      const res = await auth.handler(new Request(url, { method: "POST", headers, body: JSON.stringify({ email }) }));
      if (res.ok) return log("info", "sign_in_email_queued");
      // Better Auth stores the link before it sends, so a refusal means no email went out: take it off the count.
      const answer = (await res.json().catch(() => ({}))) as { code?: unknown };
      log("error", "sign_in_email_failed", { status: res.status, code: typeof answer.code === "string" ? answer.code.slice(0, 60) : null });
    } catch (e) {
      log("error", "sign_in_email_failed", errorFields(e));
    }
    if (spent) await counters.unhit("day", spent).catch(() => {});
  }

  // Connecting Google or GitHub to the signed-in account (Settings). Sign-in never joins accounts by matching email
  // (auth.ts), so this is the one way a person who signed up by email link can use those buttons too. Better Auth's
  // own route needs only a session; here it also needs a sign-in from the last few minutes, as deleting does, so a
  // session left open on a shared computer cannot add a way back in. Only the provider is passed on: no ID token, no
  // extra scopes, no sign-up. Better Auth then checks that the provider's verified address is this account's, and that
  // the provider account is not already another person's.
  app.post("/api/auth/link-social", async (c) => {
    const s = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!s) return c.json({ error: "signed_out" }, 401);
    if (!isFresh(s)) return c.json({ error: "sign_in_again" }, 403);
    const provider = ((await c.req.json().catch(() => null)) as { provider?: unknown } | null)?.provider;
    if ((provider !== "google" && provider !== "github") || !cfg[provider]) return c.json({ error: "unknown_provider" }, 400);
    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    const body = JSON.stringify({ provider, callbackURL: "/account", errorCallbackURL: "/account" });
    return auth.handler(new Request(c.req.url, { method: "POST", headers, body }));
  });

  // The rest of Better Auth. No answer carries a session token: it is in the HttpOnly cookie, and nowhere a script on
  // the page could read it (Better Auth's get-session would answer with the whole session row).
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const res = await auth.handler(c.req.raw);
    if (!res.headers.get("content-type")?.includes("application/json")) return res;
    const text = await res.text();
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    // At any depth. No route left on has another field called token.
    const clean = text && JSON.stringify(JSON.parse(text, (k, v) => (k === "token" ? undefined : v)));
    return new Response(clean || null, { status: res.status, headers });
  });

  app.get("/api/openapi.json", async (c) => {
    const doc = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "statuswire accounts API", version: "1" } });
    const lib = (await auth.api.generateOpenAPISchema()) as { paths: Record<string, unknown>; components?: { schemas?: Record<string, unknown> } };
    const paths = Object.fromEntries(Object.entries(lib.paths).map(([p, item]) => [`/api/auth${p}`, item]));
    doc.paths = { ...doc.paths, ...paths } as typeof doc.paths;
    doc.components = { ...doc.components, schemas: { ...lib.components?.schemas, ...doc.components?.schemas } as NonNullable<typeof doc.components>["schemas"] };
    return c.json(doc);
  });

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  // A request the route cannot read (malformed JSON, a wrong content type) is the caller's mistake: 400, not logged.
  // Every other error goes up to app.ts, which logs it as one structured line and answers without details.
  app.onError((e, c) => {
    if (e instanceof HTTPException && e.status < 500) return c.json({ error: "bad_request" }, e.status);
    throw e;
  });

  // A new install with no instance admin prints a one-time setup code to its log. Each start (on Cloudflare, each new
  // Worker instance) prints a new one; any printed code works until it expires or an admin exists, and then all of
  // them are removed.
  async function printSetupCode() {
    if (await adminExists()) return;
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const raw = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => alphabet[b % 32]).join("");
    const code = raw.match(/.{4}/g)!.join("-");
    const ctx = await auth.$context;
    await ctx.internalAdapter.createVerificationValue({
      identifier: setupCodeId(await counters.key("setup", raw)),
      value: "setup",
      expiresAt: new Date(Date.now() + LIMITS.setupCodeSeconds * 1000),
    });
    log("warn", "setup_code", { code, open: `${cfg.baseURL}/setup`, note: "Enter this code there to make the first instance admin. It works for 24 hours." });
  }

  return { app, auth, printSetupCode };
}

export type Accounts = Awaited<ReturnType<typeof makeAccounts>>;
