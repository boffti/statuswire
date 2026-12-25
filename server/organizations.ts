// Every read and write the routes make of an organization's own data: its name, members, invitations and walls.
// (Deleting a person with the organizations only they are in is in auth.ts.) The routes (organization-routes.ts,
// wall-routes.ts, accounts.ts) hold none of these queries. To reach one organization they must go through
// enter(), which checks that the signed-in person is a member with the permission needed, and hands back an object that
// can act on that one organization only. The tables are not imported by the routes; a test checks that.
//
// Each write also carries the check inside its own SQL ("holds" below), so a person whose role changes between the
// check and the write changes nothing. Writes of more than one step run as one transaction (store.atomic), and their
// conditions are in the SQL too: two requests at once are decided by the database, one after the other. Behind that,
// two unique indexes (migrations/0002) allow one Owner per organization and one membership per person in each.
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { Saved } from "../lib/walls.ts";
import { LIMITS } from "./limits.ts";
import { invitation, member, organization, user, wall, wallRequest } from "./schema.ts";
import type { DB, Store } from "./store.ts";

export type Role = "owner" | "admin" | "member" | "viewer";
export type GivenRole = Exclude<Role, "owner">;

// Who may do what in an organization. Leaving is for everyone but the Owner, checked in leave().
const ALL: readonly Role[] = ["owner", "admin", "member", "viewer"];
const MANAGERS: readonly Role[] = ["owner", "admin"];
const OWNER: readonly Role[] = ["owner"];
const EDITORS: readonly Role[] = ["owner", "admin", "member"];
const PERMISSIONS = {
  open: ALL,
  "read members": ALL,
  "read walls": ALL,
  "edit walls": EDITORS,
  leave: ALL,
  "manage members": MANAGERS,
  "manage invitations": MANAGERS,
  rename: OWNER,
  "hand over": OWNER,
  delete: OWNER,
} as const;
export type Permission = keyof typeof PERMISSIONS;

// The roles a person may give, change, remove, invite as, or cancel the invitation of. Only the Owner touches Admins.
const MANAGES: Record<Role, readonly GivenRole[]> = { owner: ["admin", "member", "viewer"], admin: ["member", "viewer"], member: [], viewer: [] };

export type Refused = { ok: false; status: 403 | 404 | 409; error: string };
const no = (status: Refused["status"], error: string): Refused => ({ ok: false, status, error });
// One answer for an organization, member, invitation or wall that does not exist and for one that is somebody else's.
const NOT_FOUND = no(404, "not_found");
// The database refused a write that passed its check a moment before: another request got there first.
const CHANGED = no(409, "changed_meanwhile");

const list = (values: readonly string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);

// A wall's id: 10 characters, each one of 32 equally likely, without the letters i, l, o and u, so that it can be read
// aloud and typed. It is an address, not a secret: what a person may see is decided by enter() alone.
// ponytail: two alike would make the second create fail with a 500, and trying again works. At a million walls the
// chance is one in a billion for each new one.
const wallId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "0123456789abcdefghjkmnpqrstvwxyz"[b % 32]).join("");

// A wall's contents as they are stored. The wall page leaves something behind when a service is taken off (an empty list
// of parts, sometimes a place in the order), and a pasted feed's id is its address, which may hold a key. So whatever is
// about a pasted feed that is not on the wall is dropped, and so are empty lists.
function toKeep(w: Saved): Saved {
  const feeds = new Set(w.custom.map((f) => f.id));
  const isHere = (id: string) => !id.startsWith("custom:") || feeds.has(id);
  return {
    ...w,
    ...(w.pins && { pins: Object.fromEntries(Object.entries(w.pins).filter(([id, parts]) => parts.length && isHere(id))) }),
    ...(w.order && { order: w.order.filter(isHere) }),
  };
}

// An invitation (the row of table "invitation" in the statement around it) that still works: not run out, and its
// sender not banned from the install since. Used, declined and cancelled invitations are deleted, so they are not here.
const works = () => sql`invitation.status = 'pending' AND invitation.expires_at > ${Date.now()}
  AND EXISTS (SELECT 1 FROM user sender WHERE sender.id = invitation.inviter_id AND coalesce(sender.banned, 0) = 0)`;

// Every session whose active organization the person is no longer in moves to the oldest one they still belong to, or
// to none. Run in the same transaction as whatever ended the membership.
const moveSessions = (orgId: string) => sql`UPDATE session SET active_organization_id =
    (SELECT m.organization_id FROM member m WHERE m.user_id = session.user_id ORDER BY m.created_at, m.id LIMIT 1)
  WHERE active_organization_id = ${orgId}
    AND NOT EXISTS (SELECT 1 FROM member m WHERE m.organization_id = ${orgId} AND m.user_id = session.user_id)`;
// A session with no active organization (its person was in none) gets the first one they join or make.
const fillSessions = (userId: string) => sql`UPDATE session SET active_organization_id =
    (SELECT m.organization_id FROM member m WHERE m.user_id = ${userId} ORDER BY m.created_at, m.id LIMIT 1)
  WHERE user_id = ${userId} AND active_organization_id IS NULL`;

// An invitation stands only while its sender could still send it. Run after a role changes or a membership ends, so
// someone who is removed leaves no way back in behind them.
const dropInvitations = (orgId: string) => sql`DELETE FROM invitation WHERE organization_id = ${orgId} AND NOT EXISTS (
  SELECT 1 FROM member m WHERE m.organization_id = invitation.organization_id AND m.user_id = invitation.inviter_id
    AND (m.role = 'owner' OR (m.role = 'admin' AND invitation.role IN (${list(MANAGES.admin)}))))`;

// An organization and its Owner, made together or not at all, if `only` holds.
const makeWithOwner = (id: string, userId: string, name: string, metadata: object | null, only: SQL) => {
  const now = Date.now();
  return [
    sql`INSERT INTO organization (id, name, slug, created_at, metadata) SELECT ${id}, ${name}, ${crypto.randomUUID()}, ${now}, ${metadata && JSON.stringify(metadata)} WHERE ${only}`,
    sql`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT ${crypto.randomUUID()}, o.id, ${userId}, 'owner', ${now} FROM organization o WHERE o.id = ${id}`,
  ];
};

// For auth.ts. A new person's personal organization. Not marked as named, so the welcome page asks.
export const makePersonalOrganization = (store: Store, userId: string, name: string) => store.atomic(makeWithOwner(crypto.randomUUID(), userId, name, null, sql`1`));

// For auth.ts. Someone banned from the install leaves no invitation behind that could work again after an unban.
export const dropInvitationsFrom = (store: Store, userId: string) => store.atomic([sql`DELETE FROM invitation WHERE inviter_id = ${userId}`]);

// Whether the Owner has named the organization, or chosen to skip it, on the welcome page. Kept in Better Auth's own
// organization.metadata column (JSON text), so it needs no column or table of its own.
function readMetadata(metadata: string | null | undefined): Record<string, unknown> {
  try {
    const o: unknown = metadata ? JSON.parse(metadata) : null;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// For auth.ts. An address with an invitation that works may make an account while sign-up is closed.
export const hasInvitationSql = (email: string) => sql`EXISTS (SELECT 1 FROM invitation WHERE lower(invitation.email) = ${email.toLowerCase()} AND ${works()})`;
export const hasInvitation = async (db: DB, email: string) => !!(await db.get<{ yes: number }>(sql`SELECT ${hasInvitationSql(email)} AS yes`))?.yes;

// For auth.ts. The organization a new session opens: the oldest membership, usually the personal organization.
export const firstOrganization = async (db: DB, userId: string) =>
  (await db.select({ id: member.organizationId }).from(member).where(eq(member.userId, userId)).orderBy(member.createdAt, member.id).get())?.id ?? null;

export function makeOrganizations(store: Store) {
  const { db } = store;
  const memberships = (userId: string) => db.$count(member, eq(member.userId, userId));

  // The gate. orgId comes from the request (or, for reading who is signed in, from the session) and is checked here
  // against the database every time; nothing is cached.
  async function enter(userId: string, orgId: string | null | undefined, permission: Permission) {
    if (!orgId) return NOT_FOUND;
    const row = await db
      .select({ name: organization.name, role: member.role, metadata: organization.metadata })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
      .get();
    if (!row) return NOT_FOUND;
    const role = row.role as Role;
    if (!PERMISSIONS[permission].includes(role)) return no(403, "not_allowed");
    return { ok: true as const, org: inside(userId, orgId, role, row.name, readMetadata(row.metadata)) };
  }

  function inside(userId: string, orgId: string, role: Role, name: string, metadata: Record<string, unknown>) {
    // Still true when the statement runs: this person is in this organization, with one of these roles, and is not banned.
    const isStill = (roles: readonly Role[]) => sql`EXISTS (SELECT 1 FROM member me JOIN user self ON self.id = me.user_id
      WHERE me.organization_id = ${orgId} AND me.user_id = ${userId} AND me.role IN (${list(roles)}) AND coalesce(self.banned, 0) = 0)`;
    // For writes: with the very role enter() saw.
    const holds = isStill([role]);
    const mine = MANAGES[role] ?? [];
    const inAnother = sql`(SELECT count(*) FROM member mine WHERE mine.user_id = ${userId}) > 1`;

    const findMember = (memberId: string) =>
      db.select({ userId: member.userId, role: member.role }).from(member).where(and(eq(member.id, memberId), eq(member.organizationId, orgId))).get();
    // A member this person may change or remove: not themselves, and not of a role above what they manage.
    async function manageable(memberId: string) {
      const target = await findMember(memberId);
      if (!target) return NOT_FOUND;
      if (target.userId === userId) return no(403, "not_yourself");
      return (mine as readonly string[]).includes(target.role) ? { ok: true as const } : no(403, "not_allowed");
    }
    const findInvitation = (invitationId: string) =>
      db
        .select({ email: invitation.email, role: invitation.role })
        .from(invitation)
        .where(and(eq(invitation.id, invitationId), eq(invitation.organizationId, orgId), works()))
        .get();

    // The organization's walls, or which of them, oldest first; null for someone who may no longer read them. One
    // statement answers both, from this person's own membership: no row means no membership, and one row without a wall
    // means there are none.
    async function findWalls(which?: SQL) {
      const rows = await db
        .select({ wall: { id: wall.id, name: wall.name, contents: wall.contents, version: wall.version } })
        .from(member)
        .leftJoin(wall, and(eq(wall.organizationId, member.organizationId), which))
        .where(and(eq(member.organizationId, orgId), eq(member.userId, userId), isStill(PERMISSIONS["read walls"])))
        .orderBy(wall.createdAt, wall.id);
      return rows.length ? rows.flatMap((r) => r.wall ?? []) : null;
    }

    return {
      id: orgId,
      name,
      role,
      named: metadata.named === true,

      async open(sessionId: string) {
        const [done] = await store.atomic([sql`UPDATE session SET active_organization_id = ${orgId} WHERE id = ${sessionId} AND user_id = ${userId} AND ${holds}`]);
        return done ? { ok: true as const } : CHANGED;
      },

      async rename(to: string) {
        // The slug is not touched: it stays the random id the organization was made with.
        const [done] = await store.atomic([
          sql`UPDATE organization SET name = ${to}, metadata = ${JSON.stringify({ ...metadata, named: true })} WHERE id = ${orgId} AND ${holds}`,
        ]);
        return done ? { ok: true as const } : CHANGED;
      },

      async members() {
        const rows = await db
          .select({ id: member.id, userId: member.userId, name: user.name, email: user.email, role: member.role, joinedAt: member.createdAt })
          .from(member)
          .innerJoin(user, eq(member.userId, user.id))
          .where(and(eq(member.organizationId, orgId), isStill(PERMISSIONS["read members"])))
          .orderBy(member.createdAt, member.id);
        return rows.map(({ userId: id, joinedAt, ...m }) => ({ ...m, you: id === userId, canManage: id !== userId && (mine as readonly string[]).includes(m.role), joinedAt: joinedAt.toISOString() }));
      },

      async setRole(memberId: string, to: GivenRole) {
        const target = await manageable(memberId);
        if (!target.ok) return target;
        if (!mine.includes(to)) return no(403, "not_allowed");
        const [done] = await store.atomic([
          sql`UPDATE member SET role = ${to} WHERE id = ${memberId} AND organization_id = ${orgId} AND user_id <> ${userId} AND role IN (${list(mine)}) AND ${holds}`,
          dropInvitations(orgId),
        ]);
        return done ? { ok: true as const } : CHANGED;
      },

      async removeMember(memberId: string) {
        const target = await manageable(memberId);
        if (!target.ok) return target;
        const [done] = await store.atomic([
          sql`DELETE FROM member WHERE id = ${memberId} AND organization_id = ${orgId} AND user_id <> ${userId} AND role IN (${list(mine)}) AND ${holds}`,
          dropInvitations(orgId),
          moveSessions(orgId),
        ]);
        return done ? { ok: true as const } : CHANGED;
      },

      // Not as Owner (hand it over first), and not the person's only organization.
      async leave() {
        if (role === "owner") return no(409, "owner_cannot_leave");
        const [done] = await store.atomic([
          sql`DELETE FROM member WHERE organization_id = ${orgId} AND user_id = ${userId} AND role <> 'owner' AND ${inAnother}`,
          dropInvitations(orgId),
          moveSessions(orgId),
        ]);
        if (done) return { ok: true as const };
        return (await memberships(userId)) <= 1 ? no(409, "only_organization") : CHANGED;
      },

      // The Owner steps down to Admin first, and only if the other person is a member and may own one more; then that
      // person becomes Owner, and only if there is none. So there are never two, and never none once it is done.
      async handOver(memberId: string) {
        const target = await findMember(memberId);
        if (!target) return NOT_FOUND;
        if (target.userId === userId) return no(403, "not_yourself");
        const [stepped] = await store.atomic([
          sql`UPDATE member SET role = 'admin' WHERE organization_id = ${orgId} AND user_id = ${userId} AND role = 'owner'
            AND EXISTS (SELECT 1 FROM member next WHERE next.id = ${memberId} AND next.organization_id = ${orgId} AND next.user_id <> ${userId}
              AND (SELECT count(*) FROM member own WHERE own.user_id = next.user_id AND own.role = 'owner') < ${LIMITS.organizationsOwned})`,
          sql`UPDATE member SET role = 'owner' WHERE id = ${memberId} AND organization_id = ${orgId}
            AND NOT EXISTS (SELECT 1 FROM member o WHERE o.organization_id = ${orgId} AND o.role = 'owner')`,
          dropInvitations(orgId),
        ]);
        if (stepped) return { ok: true as const };
        const owned = await db.$count(member, and(eq(member.userId, target.userId), eq(member.role, "owner")));
        return owned >= LIMITS.organizationsOwned ? no(409, "they_own_too_many") : CHANGED;
      },

      // Its members, invitations and walls go with it (foreign keys with ON DELETE CASCADE). Not the person's only one.
      async remove() {
        const [done] = await store.atomic([sql`DELETE FROM organization WHERE id = ${orgId} AND ${holds} AND ${inAnother}`, moveSessions(orgId)]);
        if (done) return { ok: true as const };
        return (await memberships(userId)) <= 1 ? no(409, "only_organization") : CHANGED;
      },

      async invitations() {
        const rows = await db
          .select({ id: invitation.id, email: invitation.email, role: invitation.role, invitedAt: invitation.createdAt, expiresAt: invitation.expiresAt })
          .from(invitation)
          .where(and(eq(invitation.organizationId, orgId), works(), isStill(PERMISSIONS["manage invitations"])))
          .orderBy(invitation.createdAt, invitation.id);
        return rows.map((i) => ({
          ...i,
          role: i.role ?? "",
          canManage: (mine as readonly string[]).includes(i.role ?? ""),
          invitedAt: i.invitedAt.toISOString(),
          expiresAt: i.expiresAt.toISOString(),
        }));
      },

      // Why this address cannot be invited now, if it cannot. Says nothing about whether it has an account: someone is
      // only named as a member of this organization, whose list the person asking can read.
      async inviteProblem(email: string, as: GivenRole) {
        if (!mine.includes(as)) return no(403, "not_allowed");
        const here = and(eq(invitation.organizationId, orgId), works());
        const joined = await db.select({ id: member.id }).from(member).innerJoin(user, eq(member.userId, user.id)).where(and(eq(member.organizationId, orgId), sql`lower(${user.email}) = ${email}`)).get();
        if (joined) return no(409, "already_a_member");
        if (await db.$count(invitation, and(here, sql`lower(${invitation.email}) = ${email}`))) return no(409, "already_invited");
        if ((await db.$count(invitation, here)) >= LIMITS.invitationsWaiting) return no(409, "too_many_waiting");
        return null;
      },

      // email in lower case. tokenHash: the secret in the emailed link, hashed; the secret itself is not stored.
      async invite(email: string, as: GivenRole, tokenHash: string) {
        const id = crypto.randomUUID();
        const now = Date.now();
        const [, done] = await store.atomic([
          sql`DELETE FROM invitation WHERE organization_id = ${orgId} AND lower(email) = ${email} AND NOT (${works()})`,
          sql`INSERT INTO invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id, token_hash)
            SELECT ${id}, ${orgId}, ${email}, ${as}, 'pending', ${now + LIMITS.invitationSeconds * 1000}, ${now}, ${userId}, ${tokenHash}
            WHERE ${holds}
              AND ${as} IN (${list(mine)})
              AND NOT EXISTS (SELECT 1 FROM invitation i WHERE i.organization_id = ${orgId} AND lower(i.email) = ${email})
              AND NOT EXISTS (SELECT 1 FROM member m JOIN user u ON u.id = m.user_id WHERE m.organization_id = ${orgId} AND lower(u.email) = ${email})
              AND (SELECT count(*) FROM invitation WHERE organization_id = ${orgId} AND ${works()}) < ${LIMITS.invitationsWaiting}`,
        ]);
        return done ? { ok: true as const, id } : ((await this.inviteProblem(email, as)) ?? CHANGED);
      },

      async findManageableInvitation(invitationId: string) {
        const found = await findInvitation(invitationId);
        if (!found) return NOT_FOUND;
        return (mine as readonly (string | null)[]).includes(found.role) ? { ok: true as const, email: found.email, role: found.role as GivenRole } : no(403, "not_allowed");
      },

      // A new secret and a new lifetime; the link in the earlier email stops working. Whoever sends it again is its
      // sender from then on.
      async renewInvitation(invitationId: string, tokenHash: string) {
        const [done] = await store.atomic([
          sql`UPDATE invitation SET token_hash = ${tokenHash}, expires_at = ${Date.now() + LIMITS.invitationSeconds * 1000}, inviter_id = ${userId}
            WHERE id = ${invitationId} AND organization_id = ${orgId} AND role IN (${list(mine)}) AND ${works()} AND ${holds}`,
        ]);
        return done ? { ok: true as const } : CHANGED;
      },

      async cancelInvitation(invitationId: string) {
        const found = await this.findManageableInvitation(invitationId);
        if (!found.ok) return found;
        const [done] = await store.atomic([sql`DELETE FROM invitation WHERE id = ${invitationId} AND organization_id = ${orgId} AND role IN (${list(mine)}) AND ${holds}`]);
        return done ? { ok: true as const } : CHANGED;
      },

      async walls() {
        const walls = await findWalls();
        return walls ? { ok: true as const, walls } : NOT_FOUND;
      },

      // `request` is the page's own random id for this request. The first with it makes the wall. Any after it gets the
      // same answer and makes nothing, whatever has become of the wall.
      async createWall(request: string, name: string, contents: Saved) {
        const id = wallId();
        const now = Date.now();
        const [, done] = await store.atomic([
          sql`INSERT INTO wall_request (organization_id, id, wall_id, created_at) SELECT ${orgId}, ${request}, ${id}, ${now}
            WHERE ${holds} AND (SELECT count(*) FROM wall WHERE organization_id = ${orgId}) < ${LIMITS.wallsPerOrganization}
            ON CONFLICT DO NOTHING`,
          sql`INSERT INTO wall (id, organization_id, name, contents, version, created_at, updated_at)
            SELECT ${id}, ${orgId}, ${name}, ${JSON.stringify(toKeep(contents))}, 1, ${now}, ${now}
            WHERE EXISTS (SELECT 1 FROM wall_request WHERE organization_id = ${orgId} AND id = ${request} AND wall_id = ${id})`,
          sql`DELETE FROM wall_request WHERE organization_id = ${orgId} AND id NOT IN
            (SELECT id FROM wall_request WHERE organization_id = ${orgId} ORDER BY created_at DESC, rowid DESC LIMIT ${LIMITS.wallRequests})`,
        ]);
        if (done) return { ok: true as const, id, version: 1, made: true };
        const before = await db
          .select({ id: wallRequest.wallId })
          .from(wallRequest)
          .where(and(eq(wallRequest.organizationId, orgId), eq(wallRequest.id, request), holds))
          .get();
        if (before) return { ok: true as const, id: before.id, version: 1, made: false };
        // Counted only for someone who could still have made one: nobody else learns that the organization is full.
        return (await db.$count(wall, and(eq(wall.organizationId, orgId), holds))) >= LIMITS.wallsPerOrganization ? no(409, "too_many_walls") : CHANGED;
      },

      // Written only over the version the change started from. If the wall has moved on, the answer has it as it is now,
      // and the change can be made again on top of that.
      async saveWall(id: string, from: number, to: { name?: string; contents?: Saved }) {
        const [done] = await db
          .update(wall)
          .set({ name: to.name, contents: to.contents && toKeep(to.contents), version: from + 1, updatedAt: new Date() })
          .where(and(eq(wall.id, id), eq(wall.organizationId, orgId), eq(wall.version, from), holds))
          .returning({ name: wall.name, version: wall.version });
        if (done) return { ok: true as const, ...done };
        const now = (await findWalls(eq(wall.id, id)))?.[0];
        if (!now) return NOT_FOUND;
        return now.version === from ? CHANGED : { ...no(409, "wall_changed"), wall: now };
      },

      // Whatever its version: whoever deletes a wall means the whole wall, not one state of it, and there is nothing to
      // make again on top. Somebody still changing it hears "not found" at their next save.
      async deleteWall(id: string) {
        const [done] = await store.atomic([sql`DELETE FROM wall WHERE id = ${id} AND organization_id = ${orgId} AND ${holds}`]);
        if (done) return { ok: true as const };
        return (await findWalls(eq(wall.id, id)))?.length ? CHANGED : NOT_FOUND;
      },
    };
  }

  // The rest is about one person, not one organization: what they belong to, and the invitations to their own address.

  const listFor = (userId: string) =>
    db
      .select({
        id: organization.id,
        name: organization.name,
        role: member.role,
        people: sql<number>`(SELECT count(*) FROM member others WHERE others.organization_id = ${organization.id})`,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(eq(member.userId, userId))
      .orderBy(member.createdAt, member.id);

  async function create(userId: string, name: string) {
    const id = crypto.randomUUID();
    const [done] = await store.atomic([
      ...makeWithOwner(id, userId, name, { named: true }, sql`(SELECT count(*) FROM member own WHERE own.user_id = ${userId} AND own.role = 'owner') < ${LIMITS.organizationsOwned}`),
      fillSessions(userId),
    ]);
    return done ? { ok: true as const, id } : no(409, "too_many_organizations");
  }

  // Invitations to this person's own, proven address.
  const theirs = (userId: string): SQL => sql`lower(invitation.email) = (SELECT lower(u.email) FROM user u WHERE u.id = ${userId} AND u.email_verified = 1)`;
  const shown = { id: invitation.id, organization: organization.name, role: invitation.role, from: user.email, email: invitation.email, expiresAt: invitation.expiresAt };
  const invitationsWhere = (where: SQL) =>
    db
      .select(shown)
      .from(invitation)
      .innerJoin(organization, eq(invitation.organizationId, organization.id))
      .innerJoin(user, eq(invitation.inviterId, user.id))
      .where(and(where, works()))
      .orderBy(invitation.createdAt, invitation.id);
  const show = (rows: Awaited<ReturnType<typeof invitationsWhere>>) => rows.map((i) => ({ ...i, role: i.role ?? "", expiresAt: i.expiresAt.toISOString() }));

  const invitationsFor = async (userId: string) => show(await invitationsWhere(theirs(userId)));
  const invitationByToken = async (tokenHash: string) => show(await invitationsWhere(sql`invitation.token_hash = ${tokenHash}`))[0];

  // Joins with the role the invitation holds, and uses it up, in one transaction: of two requests at once, the second
  // finds nothing.
  async function accept(userId: string, invitationId: string) {
    const found = await db.select({ organizationId: invitation.organizationId }).from(invitation).where(and(eq(invitation.id, invitationId), theirs(userId), works())).get();
    if (!found) return NOT_FOUND;
    const [joined] = await store.atomic([
      sql`INSERT INTO member (id, organization_id, user_id, role, created_at)
        SELECT ${crypto.randomUUID()}, invitation.organization_id, ${userId}, invitation.role, ${Date.now()} FROM invitation
        WHERE invitation.id = ${invitationId} AND ${theirs(userId)} AND ${works()} AND invitation.role IN (${list(MANAGES.owner)})
          AND NOT EXISTS (SELECT 1 FROM member m WHERE m.organization_id = invitation.organization_id AND m.user_id = ${userId})`,
      sql`DELETE FROM invitation WHERE id = ${invitationId} AND ${theirs(userId)}
        AND EXISTS (SELECT 1 FROM member m WHERE m.organization_id = invitation.organization_id AND m.user_id = ${userId})`,
      fillSessions(userId),
    ]);
    return joined ? { ok: true as const, organizationId: found.organizationId } : NOT_FOUND;
  }

  async function decline(userId: string, invitationId: string) {
    const [done] = await store.atomic([sql`DELETE FROM invitation WHERE id = ${invitationId} AND ${theirs(userId)} AND ${works()}`]);
    return done ? { ok: true as const } : NOT_FOUND;
  }

  return { enter, listFor, create, invitationsFor, invitationByToken, accept, decline, hasInvitation: (email: string) => hasInvitation(db, email) };
}

export type Organizations = ReturnType<typeof makeOrganizations>;
