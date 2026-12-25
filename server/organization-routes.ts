// The routes for organizations, their members and invitations. Mounted in Accounts mode only (accounts.ts). Every one
// that names an organization goes through the gate, orgs.enter() in organizations.ts, with the id from the address and
// the permission it needs; this file has no database access of its own.
import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { cleanOrgName } from "./auth.ts";
import type { Hit } from "./counters.ts";
import { invitation as invitationEmail, type Email } from "./email-templates.ts";
import { LIMITS } from "./limits.ts";
import { log } from "./log.ts";
import type { GivenRole, Organizations, Permission, Refused } from "./organizations.ts";

export const Problem = z.object({ error: z.string(), retryAfter: z.number().optional() }).openapi("Problem");
const ID = z.string().min(1).max(64);
const GIVEN_ROLE = z.enum(["admin", "member", "viewer"]);
const NOTHING = z.object({}).strict();
export const Ok = z.object({ ok: z.literal(true) });
const Invitation = z.object({ id: z.string(), organization: z.string(), role: z.string(), from: z.string(), email: z.string(), expiresAt: z.string() });

export const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { "application/json": { schema } }, description });
const problems = {
  400: json(Problem, "The request cannot be used"),
  401: json(Problem, "Not signed in"),
  403: json(Problem, "Not allowed for this person's role (not_allowed), on themselves (not_yourself), or without a recent sign-in (sign_in_again)"),
  404: json(Problem, "Not found, or not this person's"),
  409: json(Problem, "Not possible as things are; error says why"),
  429: json(Problem, "Too many"),
};

type Answers = Record<number, ReturnType<typeof json>>;
// more: answers of this route's own, beside or in place of the ones in problems.
export function route<M extends "get" | "post", P extends string, A extends z.ZodType, B extends z.ZodType = typeof NOTHING, R extends Answers = Record<never, never>>(method: M, path: P, summary: string, answer: A, body?: B, more?: R) {
  const params = z.object(Object.fromEntries([...path.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], ID])));
  return createRoute({
    method,
    path,
    summary,
    request: { params, ...(method === "post" && { body: { content: { "application/json": { schema: (body ?? NOTHING) as B } }, required: true } }) } as {
      params: typeof params;
      body: { content: { "application/json": { schema: B } }; required: true };
    },
    responses: { 200: json(answer, "Done"), ...problems, ...(more as R) },
  });
}

export const org = "/api/organizations/{id}";
const routes = {
  list: route("get", "/api/organizations", "The signed-in person's organizations", z.object({ organizations: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), people: z.number(), active: z.boolean() })), canCreate: z.boolean() })),
  create: route("post", "/api/organizations", "Make an organization, as its Owner. Does not open it.", z.object({ ok: z.literal(true), id: z.string(), name: z.string() }), z.object({ name: z.string().max(1000) }).strict()),
  open: route("post", `${org}/open`, "Make it this session's active organization. Any member.", Ok),
  leave: route("post", `${org}/leave`, "Leave it. Any member but the Owner, and not a person's only organization.", Ok),
  rename: route("post", `${org}/name`, "Rename it. Owner only.", z.object({ ok: z.literal(true), name: z.string() }), z.object({ name: z.string().max(1000) }).strict()),
  handOver: route("post", `${org}/owner`, "Make another member the Owner; the Owner becomes an Admin. Owner only, with a recent sign-in.", Ok, z.object({ memberId: ID }).strict()),
  remove: route("post", `${org}/delete`, "Delete it and everything under it. Owner only, with a recent sign-in, and not a person's only organization.", Ok),
  members: route(
    "get",
    `${org}/members`,
    "Its members. Any member.",
    z.object({ members: z.array(z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.string(), you: z.boolean(), canManage: z.boolean(), joinedAt: z.string() })) }),
  ),
  setRole: route("post", `${org}/members/{memberId}/role`, "Change a member's role. The Owner; an Admin for Members and Viewers. Never one's own.", Ok, z.object({ role: GIVEN_ROLE }).strict()),
  removeMember: route("post", `${org}/members/{memberId}/remove`, "Remove a member. The Owner; an Admin for Members and Viewers.", Ok),
  invitations: route(
    "get",
    `${org}/invitations`,
    "Invitations waiting. Owner and Admins.",
    z.object({ invitations: z.array(z.object({ id: z.string(), email: z.string(), role: z.string(), canManage: z.boolean(), invitedAt: z.string(), expiresAt: z.string() })) }),
  ),
  invite: route("post", `${org}/invitations`, "Invite an address by email. The Owner; an Admin for Members and Viewers.", z.object({ ok: z.literal(true), id: z.string() }), z.object({ email: z.string().max(1000), role: GIVEN_ROLE }).strict()),
  sendAgain: route("post", `${org}/invitations/{invitationId}/send`, "Send an invitation again, with a new link and a new lifetime. The earlier link stops working.", Ok),
  cancel: route("post", `${org}/invitations/{invitationId}/cancel`, "Cancel an invitation.", Ok),
  mine: route("get", "/api/invitations", "Invitations to the signed-in person's address", z.object({ invitations: z.array(Invitation) })),
  look: route("post", "/api/invitations/look", "What an emailed invitation is for, by the secret in its link. Needs no sign-in, signs nobody in, and does not use it up.", Invitation, z.object({ token: z.string().min(1).max(200) }).strict()),
  accept: route("post", "/api/invitations/{id}/accept", "Join. Only signed in with the invited address.", z.object({ ok: z.literal(true), organizationId: z.string() })),
  decline: route("post", "/api/invitations/{id}/decline", "Decline. Only signed in with the invited address.", Ok),
};

type Person = { userId: string; email: string; sessionId: string; activeId: string | null; fresh: boolean };
type Kit = {
  orgs: Organizations;
  baseURL: string;
  // The signed-in person, read from the database on every request, or null.
  person: (c: Context) => Promise<Person | null>;
  cleanEmail: (raw: unknown) => string | null;
  hashToken: (token: string) => Promise<string>;
  // Counts an invitation email against every limit it has, or against none and says when to try again.
  spendInvitation: (sender: string, orgId: string, email: string) => Promise<{ ok: true; giveBack: () => Promise<void> } | { ok: false; retryAfter: number }>;
  limitLook: (c: Context) => Promise<Hit>;
  post: (to: string, message: Email) => void;
};

// The gate and the answers to a refusal, for the routes in wall-routes.ts.
export type OrganizationKit = ReturnType<typeof addOrganizationRoutes>;

export function addOrganizationRoutes(app: OpenAPIHono, kit: Kit) {
  const { orgs } = kit;
  const signedOut = (c: Context) => c.json({ error: "signed_out" }, 401);
  const refuse = (c: Context, r: Refused) => c.json({ error: r.error }, r.status);
  const tooMany = (c: Context, retryAfter: number) => {
    c.header("retry-after", String(retryAfter));
    return c.json({ error: "too_many_requests", retryAfter }, 429);
  };

  // Who is asking, then the gate, then (for what cannot be undone) a recent sign-in. as: who the page takes them for,
  // since another tab can have signed somebody else in after the page was opened.
  async function enter(c: Context, orgId: string, permission: Permission, needs: { fresh?: boolean; as?: string } = {}) {
    const who = await kit.person(c);
    if (!who) return { no: signedOut(c) };
    // Before anything is said about the organization: "not found" would be about somebody else's place in it.
    if (needs.as !== undefined && needs.as !== who.userId) return { no: refuse(c, { ok: false, status: 409, error: "someone_else" }) };
    const r = await orgs.enter(who.userId, orgId, permission);
    if (!r.ok) {
      log("warn", "organization_refused", { userId: who.userId, permission, reason: r.error });
      return { no: refuse(c, r) };
    }
    if (needs.fresh && !who.fresh) return { no: refuse(c, { ok: false, status: 403, error: "sign_in_again" }) };
    return { who, org: r.org };
  }

  app.openapi(routes.list, async (c) => {
    const who = await kit.person(c);
    if (!who) return signedOut(c);
    const mine = await orgs.listFor(who.userId);
    return c.json({ organizations: mine.map((o) => ({ ...o, active: o.id === who.activeId })), canCreate: mine.filter((o) => o.role === "owner").length < LIMITS.organizationsOwned }, 200);
  });

  app.openapi(routes.create, async (c) => {
    const who = await kit.person(c);
    if (!who) return signedOut(c);
    const name = cleanOrgName(c.req.valid("json").name);
    if (!name) return c.json({ error: "invalid_name" }, 400);
    const r = await orgs.create(who.userId, name);
    if (!r.ok) return refuse(c, r);
    log("info", "organization_created", { organizationId: r.id, userId: who.userId });
    return c.json({ ok: true as const, id: r.id, name }, 200);
  });

  app.openapi(routes.open, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "open");
    if (e.no) return e.no;
    const r = await e.org.open(e.who.sessionId);
    return r.ok ? c.json({ ok: true as const }, 200) : refuse(c, r);
  });

  app.openapi(routes.leave, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "leave");
    if (e.no) return e.no;
    const r = await e.org.leave();
    if (!r.ok) return refuse(c, r);
    log("info", "organization_left", { organizationId: e.org.id, userId: e.who.userId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.rename, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "rename");
    if (e.no) return e.no;
    const name = cleanOrgName(c.req.valid("json").name);
    if (!name) return c.json({ error: "invalid_name" }, 400);
    const r = await e.org.rename(name);
    if (!r.ok) return refuse(c, r);
    log("info", "organization_named", { organizationId: e.org.id, userId: e.who.userId });
    return c.json({ ok: true as const, name }, 200);
  });

  app.openapi(routes.handOver, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "hand over", { fresh: true });
    if (e.no) return e.no;
    const { memberId } = c.req.valid("json");
    const r = await e.org.handOver(memberId);
    if (!r.ok) return refuse(c, r);
    log("info", "organization_handed_over", { organizationId: e.org.id, userId: e.who.userId, memberId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.remove, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "delete", { fresh: true });
    if (e.no) return e.no;
    const r = await e.org.remove();
    if (!r.ok) return refuse(c, r);
    log("info", "organization_deleted", { organizationId: e.org.id, userId: e.who.userId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.members, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "read members");
    if (e.no) return e.no;
    return c.json({ members: await e.org.members() }, 200);
  });

  app.openapi(routes.setRole, async (c) => {
    const { id, memberId } = c.req.valid("param");
    const e = await enter(c, id, "manage members");
    if (e.no) return e.no;
    const { role } = c.req.valid("json");
    const r = await e.org.setRole(memberId, role);
    if (!r.ok) return refuse(c, r);
    log("info", "member_role_changed", { organizationId: e.org.id, userId: e.who.userId, memberId, role });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.removeMember, async (c) => {
    const { id, memberId } = c.req.valid("param");
    const e = await enter(c, id, "manage members");
    if (e.no) return e.no;
    const r = await e.org.removeMember(memberId);
    if (!r.ok) return refuse(c, r);
    log("info", "member_removed", { organizationId: e.org.id, userId: e.who.userId, memberId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.invitations, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "manage invitations");
    if (e.no) return e.no;
    return c.json({ invitations: await e.org.invitations() }, 200);
  });

  // The email goes out after the answer. Nothing here looks up whether the address has an account, so neither the
  // answer nor its timing can say.
  const newToken = async () => {
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return { token, hash: await kit.hashToken(token) };
  };
  const mail = (who: Person, to: string, role: GivenRole, token: string) =>
    // The secret rides after #, which browsers never send to a server.
    kit.post(to, invitationEmail({ url: `${kit.baseURL}/invitation#token=${token}`, from: who.email, role: role[0].toUpperCase() + role.slice(1), days: LIMITS.invitationSeconds / 86400 }));

  app.openapi(routes.invite, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "manage invitations");
    if (e.no) return e.no;
    const { email: typed, role } = c.req.valid("json");
    const email = kit.cleanEmail(typed);
    if (!email) return c.json({ error: "invalid_email" }, 400);
    const problem = await e.org.inviteProblem(email, role);
    if (problem) return refuse(c, problem);
    const spent = await kit.spendInvitation(e.who.email, e.org.id, email);
    if (!spent.ok) return tooMany(c, spent.retryAfter);
    const { token, hash } = await newToken();
    const r = await e.org.invite(email, role, hash);
    if (!r.ok) {
      await spent.giveBack();
      return refuse(c, r);
    }
    mail(e.who, email, role, token);
    log("info", "invitation_made", { organizationId: e.org.id, userId: e.who.userId, invitationId: r.id, role });
    return c.json({ ok: true as const, id: r.id }, 200);
  });

  app.openapi(routes.sendAgain, async (c) => {
    const { id, invitationId } = c.req.valid("param");
    const e = await enter(c, id, "manage invitations");
    if (e.no) return e.no;
    const found = await e.org.findManageableInvitation(invitationId);
    if (!found.ok) return refuse(c, found);
    const spent = await kit.spendInvitation(e.who.email, e.org.id, found.email);
    if (!spent.ok) return tooMany(c, spent.retryAfter);
    const { token, hash } = await newToken();
    const r = await e.org.renewInvitation(invitationId, hash);
    if (!r.ok) {
      await spent.giveBack();
      return refuse(c, r);
    }
    mail(e.who, found.email, found.role, token);
    log("info", "invitation_sent_again", { organizationId: e.org.id, userId: e.who.userId, invitationId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.cancel, async (c) => {
    const { id, invitationId } = c.req.valid("param");
    const e = await enter(c, id, "manage invitations");
    if (e.no) return e.no;
    const r = await e.org.cancelInvitation(invitationId);
    if (!r.ok) return refuse(c, r);
    log("info", "invitation_cancelled", { organizationId: e.org.id, userId: e.who.userId, invitationId });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(routes.mine, async (c) => {
    const who = await kit.person(c);
    if (!who) return signedOut(c);
    return c.json({ invitations: await orgs.invitationsFor(who.userId) }, 200);
  });

  // For the page the emailed link opens. The secret is what lets someone see this, signed in or not; joining needs a
  // sign-in with the invited address all the same.
  app.openapi(routes.look, async (c) => {
    const h = await kit.limitLook(c);
    if (!h.allowed) return tooMany(c, h.retryAfter);
    const found = await orgs.invitationByToken(await kit.hashToken(c.req.valid("json").token));
    return found ? c.json(found, 200) : c.json({ error: "not_found" }, 404);
  });

  app.openapi(routes.accept, async (c) => {
    const who = await kit.person(c);
    if (!who) return signedOut(c);
    const { id } = c.req.valid("param");
    const r = await orgs.accept(who.userId, id);
    if (!r.ok) return refuse(c, r);
    log("info", "invitation_accepted", { organizationId: r.organizationId, userId: who.userId, invitationId: id });
    return c.json({ ok: true as const, organizationId: r.organizationId }, 200);
  });

  app.openapi(routes.decline, async (c) => {
    const who = await kit.person(c);
    if (!who) return signedOut(c);
    const { id } = c.req.valid("param");
    const r = await orgs.decline(who.userId, id);
    if (!r.ok) return refuse(c, r);
    log("info", "invitation_declined", { userId: who.userId, invitationId: id });
    return c.json({ ok: true as const }, 200);
  });

  return { enter, refuse };
}
