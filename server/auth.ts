// Better Auth, configured for statuswire. Nothing in the library is changed; every choice below is an option or a hook.
// docs/accounts-threats.md says which attack each choice answers.
import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { createAccessControl } from "better-auth/plugins/access";
import { admin } from "better-auth/plugins/admin";
import { defaultStatements as instanceStatements, userAc } from "better-auth/plugins/admin/access";
import { magicLink } from "better-auth/plugins/magic-link";
import { openAPI } from "better-auth/plugins/open-api";
import { organization } from "better-auth/plugins/organization";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";
import { like, sql } from "drizzle-orm";
import type { AuthContext } from "better-auth";
import type { Config } from "./config.ts";
import type { Counters } from "./counters.ts";
import { signInLink } from "./email-templates.ts";
import { LIMITS } from "./limits.ts";
import { errorFields, log } from "./log.ts";
import type { Send } from "./mail.ts";
import { dropInvitationsFrom, firstOrganization, hasInvitation, hasInvitationSql, makePersonalOrganization } from "./organizations.ts";
import * as schema from "./schema.ts";
import type { DB, Store } from "./store.ts";

// Organization roles. Owner, Admin and Member keep Better Auth's own permissions; Viewer has none to manage the
// organization. Instance admin (user.role "admin") is a separate thing, from the admin plugin below.
const orgAc = createAccessControl(defaultStatements);
export const orgRoles = {
  owner: orgAc.newRole(ownerAc.statements),
  admin: orgAc.newRole(adminAc.statements),
  member: orgAc.newRole(memberAc.statements),
  viewer: orgAc.newRole({}),
};

// The instance admin can list, ban, unban and remove people, and end their sessions. Nothing else from Better Auth's
// admin role: not impersonate, not set-email, set-password, set-phone or update (each lets the admin sign in as the
// person, by acting as them or by pointing their account at an address the admin reads), not create or set-role
// (nothing in statuswire needs them), not get (list shows the same), and not the session list (it returns each
// session's token). The routes for all of these are switched off in disabledPaths below as well.
const instanceAc = createAccessControl(instanceStatements);
const instanceRoles = {
  admin: instanceAc.newRole({ user: ["list", "ban", "delete"], session: ["revoke"] }),
  user: instanceAc.newRole(userAc.statements),
};
// Better Auth routes statuswire has no page or use for. Each answers 404.
const OFF_PATHS = [
  // Admin routes for the permissions left out above.
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
  "/admin/update-user",
  "/admin/set-user-password",
  "/admin/set-role",
  "/admin/create-user",
  "/admin/get-user",
  "/admin/list-user-sessions",
  // Session routes that answer with session tokens, or take one. /api/account/sessions does the same with ids.
  "/list-sessions",
  "/revoke-session",
  "/update-session",
  // Refuses to disconnect the only provider, though the email link always works. /api/account/providers does it.
  "/unlink-account",
  // Every organization route. statuswire's own (organization-routes.ts) do this work, behind one gate; the personal
  // organization is made by the server.
  ...[
    "create", "check-slug", "update", "delete", "set-active", "get-full-organization", "get-organization", "list",
    "invite-member", "cancel-invitation", "accept-invitation", "get-invitation", "reject-invitation", "list-invitations",
    "list-user-invitations", "remove-member", "update-member-role", "get-active-member", "get-active-member-role",
    "leave", "list-members", "has-permission",
  ].map((p) => `/organization/${p}`),
];

// Set by the setup route for the one address allowed to become the first instance admin. Kept in Better Auth's own
// verification table, so it needs no table of its own.
export const pendingAdmin = (email: string) => `instance-setup-admin:${email.toLowerCase()}`;
export const hasRole = (role: string | undefined | null, name: string) => (role ?? "").split(",").map((r) => r.trim()).includes(name);
const refuse = (code: string, message: string) => new APIError("FORBIDDEN", { code, message });

// Characters that show nothing themselves: direction marks, overrides and isolates (Bidi_Control), the rest of the
// format characters (Cf: zero-width space and joiners, soft hyphen, byte-order mark, tag characters, U+180E), and
// lone surrogate halves (Cs), which cannot be stored as text. A name can use them to show other than it reads, or
// to look empty.
const INVISIBLE = /[\p{Bidi_Control}\p{Cf}\p{Cs}]/u;
// A name made only of these looks blank, so it counts as empty: white space, characters Unicode says to draw as
// nothing (Default_Ignorable_Code_Point: the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, variation selectors,
// the combining grapheme joiner U+034F, the Khmer U+17B4 and U+17B5), and the blank Braille pattern U+2800.
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u;

// An organization name as typed, trimmed; null if it is empty or looks blank, is too long (in code points), or has
// control, line-break or invisible characters.
export function cleanOrgName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  if (BLANK.test(name) || [...name].length > LIMITS.orgNameMax || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name) || INVISIBLE.test(name)) return null;
  return name;
}

// A person's name, from Settings or from Google or GitHub: invisible characters removed, control and
// line-break characters turned into spaces, runs of spaces made one, trimmed, and cut to the longest allowed (in code
// points). A name that looks blank after that is empty.
export function cleanPersonName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const flat = raw.replace(new RegExp(INVISIBLE.source, "gu"), "").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/gu, " ").trim();
  const name = [...flat].slice(0, LIMITS.personNameMax).join("").trim();
  return BLANK.test(name) ? "" : name;
}

// Deletes a person and everything stored about them, in one transaction, or nothing at all while they own an
// organization that has other members (false). The condition is in every statement, so someone who joins at the same
// moment is either there before, and stops it, or finds the invitation gone. What goes: organizations only they are
// in, invitations to their address, sign-in links waiting for it, a Connect they started, the setup marker, their
// address's sign-in limit counter (the count of invitations they sent stays until it runs out, so that deleting the
// account does not give the day's allowance back), and
// the user row, with which their sessions, sign-in methods, memberships and the invitations they sent go (foreign keys
// with ON DELETE CASCADE). Addresses are compared in lower case. Used by "delete my data" and when the instance admin
// removes someone.
export async function forgetPerson(store: Store, userId: string, email: string, emailKey: string): Promise<boolean> {
  const e = email.toLowerCase();
  const allowed = sql`NOT EXISTS (SELECT 1 FROM member mine JOIN member other ON other.organization_id = mine.organization_id AND other.user_id <> mine.user_id
    WHERE mine.user_id = ${userId} AND mine.role = 'owner')`;
  const done = await store.atomic([
    sql`DELETE FROM organization WHERE id IN (SELECT m.organization_id FROM member m WHERE m.user_id = ${userId})
      AND (SELECT count(*) FROM member m2 WHERE m2.organization_id = organization.id) = 1 AND ${allowed}`,
    sql`DELETE FROM invitation WHERE lower(email) = ${e} AND ${allowed}`,
    sql`DELETE FROM verification WHERE identifier LIKE 'magic-link:%' AND lower(CASE WHEN json_valid(value) THEN json_extract(value, '$.email') END) = ${e} AND ${allowed}`,
    // The state of a Google or GitHub sign-in started from Settings (Connect) names the person and their address.
    sql`DELETE FROM verification WHERE ${allowed}
      AND (CASE WHEN json_valid(value) THEN json_extract(value, '$.link.userId') END = ${userId} OR lower(CASE WHEN json_valid(value) THEN json_extract(value, '$.link.email') END) = ${e})`,
    sql`DELETE FROM verification WHERE lower(identifier) = ${pendingAdmin(e)} AND ${allowed}`,
    sql`DELETE FROM limit_counter WHERE key = ${emailKey} AND ${allowed}`,
    sql`DELETE FROM user WHERE id = ${userId} AND ${allowed}`,
  ]);
  return done[done.length - 1] > 0;
}

// A Better Auth message, without the parameters of a failed query (which can hold addresses and tokens) and with
// anything shaped like an email address taken out.
const safeMessage = (message: string) => message.split(/\n\s*params:/)[0].replace(/[^\s@"'<>(),;:]+@[^\s@"'<>(),;:]+/g, "[address]").slice(0, 500);

// The hooks below need the finished auth object; it is filled in right after it is made.
type Late = { $context: Promise<AuthContext> };

// Better Auth reads a provider's address in lower case, and a few characters outside ASCII turn into plain letters there
// (the Kelvin sign U+212A becomes k), so a provider account with one address could make or open the account of another.
// Such an address is dropped before that, and a sign-in with no address is refused.
const asciiEmail = ({ email }: { email?: string | null }) => (email && /[^\x00-\x7F]/.test(email) ? { email: undefined } : {});

export function createAuth({ store, cfg, send, bg, counters }: { store: Store; cfg: Config; send: Send; bg: (p: Promise<unknown>) => void; counters: Counters }) {
  const { db } = store;
  const late = {} as { auth: Late };
  const auth = betterAuth({
    appName: "statuswire",
    baseURL: cfg.baseURL,
    basePath: "/api/auth",
    secret: cfg.secret,
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    telemetry: { enabled: false },
    emailAndPassword: { enabled: false },
    socialProviders: {
      // disableIdTokenSignIn: no sign-in (or linking) with an ID token the browser sends. The pages never do it, and for
      // Google it would make the server fetch Google's signing keys from www.googleapis.com. Sign-in goes through the
      // provider's page and the callback only.
      ...(cfg.google && { google: { clientId: cfg.google.clientId, clientSecret: cfg.google.clientSecret, disableIdTokenSignIn: true, mapProfileToUser: asciiEmail } }),
      ...(cfg.github && { github: { clientId: cfg.github.clientId, clientSecret: cfg.github.clientSecret, disableIdTokenSignIn: true, mapProfileToUser: asciiEmail } }),
    },
    account: {
      // An existing account is never joined to a Google or GitHub sign-in by matching email. No trusted providers.
      accountLinking: { disableImplicitLinking: true },
    },
    session: {
      // Off: with it on, a session removed on the server stays usable from its cookie until the cache expires.
      cookieCache: { enabled: false },
    },
    // Set here, not left to NODE_ENV, which a Worker does not set.
    rateLimit: {
      enabled: true,
      window: LIMITS.authRequestsPerIp.window,
      max: LIMITS.authRequestsPerIp.max,
      // Sign-in emails have their own limits (per IP, per address, per day) in accounts.ts, counted before this runs.
      // The plugin's built-in 5-a-minute rule is switched off so limits.ts stays the one place they are set.
      customRules: { "/sign-in/magic-link": false },
      customStorage: {
        consume: async (key, rule) => {
          const h = await counters.hit(await counters.key("auth", key), rule);
          return { allowed: h.allowed, retryAfter: h.allowed ? null : h.retryAfter };
        },
      },
    },
    disabledPaths: [
      ...OFF_PATHS,
      // The link in the email opens a page, and only a button press there signs in (POST /api/sign-in/link). A mail
      // scanner that follows the link cannot use it up.
      "/magic-link/verify",
    ],
    // An unexpected error in a Better Auth route goes up to app.ts, which logs its name, code and request id only.
    // Otherwise the library prints the whole error, and a failed query's message holds its parameters.
    // errorURL: a Google or GitHub sign-in that fails before it knows where to send errors (a state that does not
    // check out), and Better Auth's own /error page, go to the sign-in page, which shows the error. The library's error
    // page would link to better-auth.com.
    onAPIError: { throw: true, errorURL: "/sign-in" },
    advanced: {
      // A host-only cookie: __Host- means Secure, Path=/ and no Domain, so no other subdomain can read or set it.
      // useSecureCookies stays false only because it would put __Secure- in front of the name; Secure comes from below.
      useSecureCookies: false,
      defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "lax", path: "/" },
      cookiePrefix: "sw",
      cookies: { session_token: { name: "__Host-sw_session" } },
      // The entries set this header from the connection (Node) or Cloudflare's CF-Connecting-IP, replacing any sent.
      ipAddress: { ipAddressHeaders: ["x-sw-client-ip"] },
      backgroundTasks: { handler: bg },
    },
    logger: {
      level: "warn",
      log: (level, message) => log(level === "error" ? "error" : "warn", "auth_library", { message: safeMessage(String(message)) }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // No account from an address nobody has proven. Email links prove it; a provider must say it checked.
            if (!user.emailVerified) throw refuse("EMAIL_NOT_VERIFIED", "This sign-in did not come with a verified email address");
            const ctx = await late.auth.$context;
            const setup = await ctx.internalAdapter.findVerificationValue(pendingAdmin(user.email));
            const isFirstAdmin = !!setup && setup.expiresAt > new Date();
            // While sign-up is closed, an invitation that still works lets its own address in, and only that one. This
            // is checked again here, when the account is made, for the email link, Google and GitHub alike.
            const invited = cfg.mode === "accounts" && cfg.signUp === "closed" && (await hasInvitation(db, user.email));
            if (!isFirstAdmin && !invited && cfg.signUp === "closed") throw refuse("SIGN_UP_CLOSED", "This install does not take new accounts");
            if (isFirstAdmin) await ctx.internalAdapter.deleteVerificationByIdentifier(pendingAdmin(user.email));
            // Nothing from the provider's profile but the name, cleaned: no picture address is kept.
            return { data: { ...user, name: cleanPersonName(user.name), image: null, ...(isFirstAdmin && { role: "admin" }) } };
          },
          after: async (user) => {
            if (hasRole((user as { role?: string }).role, "admin")) await clearSetupCodes(db);
            else if (cfg.mode === "accounts" && cfg.signUp === "closed") {
              // The invitation was there a moment ago, in before(). If it has gone since, so does the account: one
              // statement decides, with the user row already written.
              const [gone] = await store.atomic([sql`DELETE FROM user WHERE id = ${user.id} AND NOT ${hasInvitationSql(user.email)}`]);
              if (gone) throw refuse("SIGN_UP_CLOSED", "This install does not take new accounts");
            }
            // Everyone gets a personal organization, as its Owner, named after them, else the part of their address
            // before the @. Made here and not by Better Auth, which writes the two rows one after the other.
            const name = cleanOrgName(user.name) ?? cleanOrgName(user.email.split("@")[0]) ?? "Personal";
            await makePersonalOrganization(store, user.id, name);
          },
        },
        update: {
          before: async (user) => {
            // An account's address never changes: a new address is a new account. (Changing it would let whoever
            // changed it sign in as the person with a link sent to the new address.)
            // Better Auth can pass a field it is not changing as undefined, so "given" means not undefined.
            if (user.email !== undefined) throw refuse("EMAIL_FIXED", "An account's email address cannot be changed");
            // No picture address either: the pages show initials, and a URL here would be loaded by others.
            if (user.image === undefined && user.name === undefined) return undefined;
            return { data: { ...user, ...(user.image !== undefined && { image: null }), ...(user.name !== undefined && { name: cleanPersonName(user.name) }) } };
          },
          after: async (user) => {
            if ((user as { banned?: boolean | null }).banned) await dropInvitationsFrom(store, user.id);
          },
        },
        // The instance admin removing someone (Better Auth's /admin/remove-user) forgets the same things as "delete my
        // data" does, under the same rule: not while they own an organization with other members. The person is already
        // gone when the library goes on to delete the row itself, which then finds nothing.
        delete: {
          before: async (user) => {
            if (!(await forgetPerson(store, user.id, user.email, await counters.key("email", user.email.toLowerCase()))))
              throw new APIError("CONFLICT", { code: "OWNER_OF_SHARED_ORGANIZATION", message: "This person owns an organization that has other members" });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            // The person's oldest organization is active from the start, and the session keeps no IP address or browser
            // string.
            return { data: { ...session, ipAddress: null, userAgent: null, activeOrganizationId: await firstOrganization(db, session.userId) } };
          },
        },
      },
      account: {
        // statuswire never calls Google or GitHub for the person, so it keeps none of their tokens.
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
    },
    plugins: [
      magicLink({
        expiresIn: LIMITS.signInLinkSeconds,
        storeToken: "hashed",
        sendMagicLink: async ({ email, token }) => {
          // The token rides after #, which browsers never send to a server, to a page that asks for a click.
          const url = `${cfg.baseURL}/sign-in/link#token=${encodeURIComponent(token)}`;
          const message = signInLink({ url, minutes: LIMITS.signInLinkSeconds / 60 });
          // Sent after the answer, so the answer takes the same time whether or not an email goes out.
          bg(send(email, message).then(() => log("info", "mail_sent", { template: message.template }), (e) => log("error", "mail_failed", { template: message.template, ...errorFields(e) })));
        },
      }),
      organization({
        ac: orgAc,
        roles: orgRoles,
        creatorRole: "owner",
        allowUserToCreateOrganization: false,
        // The secret in an invitation's link, hashed (organizations.ts).
        schema: { invitation: { additionalFields: { tokenHash: { type: "string", required: false, unique: true, input: false, returned: false } } } },
        organizationHooks: {
          // One Owner per organization. Nobody can be made Owner after the organization exists, and the Owner cannot
          // step down (Better Auth already stops the last Owner leaving or being removed). With every organization route
          // off (OFF_PATHS) none of them runs; they are kept so that switching a route back on does not also switch
          // the rule off.
          beforeAddMember: async ({ member, organization }) => {
            if (hasRole(member.role, "owner") && (await ownerCount(db, organization.id)) > 0) throw refuse("ONE_OWNER", "An organization has one Owner");
          },
          beforeUpdateMemberRole: async ({ member, newRole }) => {
            if (hasRole(newRole, "owner") !== hasRole(member.role, "owner")) throw refuse("ONE_OWNER", "An organization has one Owner");
          },
          beforeCreateInvitation: async ({ invitation }) => {
            if (hasRole(invitation.role, "owner")) throw refuse("ONE_OWNER", "An organization has one Owner");
          },
          // Only the Owner changes the organization through Better Auth's own update route, the same rule as
          // /api/organization/name, and a new name passes the same check.
          beforeUpdateOrganization: async ({ organization, member }) => {
            if (!hasRole(member.role, "owner")) throw refuse("OWNER_ONLY", "Only the Owner can change the organization");
            if (organization.name !== undefined && !cleanOrgName(organization.name)) throw new APIError("BAD_REQUEST", { code: "INVALID_NAME", message: "That name cannot be used" });
            return organization.name === undefined ? undefined : { data: { ...organization, name: cleanOrgName(organization.name)! } };
          },
        },
      }),
      admin({ ac: instanceAc, roles: instanceRoles }),
      // Only for /api/openapi.json. Its own reference page loads a script from a CDN, so it is off.
      openAPI({ disableDefaultReference: true }),
    ],
  });
  late.auth = auth as unknown as Late;
  return auth;
}

const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

async function ownerCount(db: DB, organizationId: string) {
  const rows = await db.query.member.findMany({ where: (m, { eq }) => eq(m.organizationId, organizationId) });
  return rows.filter((m) => hasRole(m.role, "owner")).length;
}

async function clearSetupCodes(db: DB) {
  await db.delete(schema.verification).where(like(schema.verification.identifier, "instance-setup%"));
}

export type Auth = ReturnType<typeof createAuth>;
