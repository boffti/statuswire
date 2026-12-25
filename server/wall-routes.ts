// The routes for an organization's saved walls. Mounted in Accounts mode only (accounts.ts). As in
// organization-routes.ts, every one goes through the gate, orgs.enter(), and this file has no database access of its own.
import { z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { Via } from "../lib/adapters.ts";
import { LIMITS } from "./limits.ts";
import { log } from "./log.ts";
import { json, Ok, org, Problem, route, type OrganizationKit } from "./organization-routes.ts";

const L = LIMITS.wall;
const once = (values: string[]) => new Set(values).size === values.length;
const text = z.string().max(L.textLength);
// http and https only: the wall reads one of these and links to the other.
const isAddress = (v: string) => /^https?:\/\//i.test(v) && URL.canParse(v);
const address = z.string().max(L.addressLength).refine(isAddress);
// A catalogue service. Not checked against the catalogue: a page may know services this server does not.
const isService = (v: string) => /^[a-z0-9-]{1,64}$/.test(v) && v !== "constructor";
const FEED = "custom:";
// Either kind of service on a wall: from the catalogue, or a pasted feed, which goes by its address.
const service = z
  .string()
  .max(FEED.length + L.addressLength)
  .refine((v) => isService(v) || (v.startsWith(FEED) && isAddress(v.slice(FEED.length))));
// Every way of reading a feed there is. The type makes the build fail when lib/adapters.ts has one that is not here;
// the list itself cannot be imported, since the server's image holds server/ and not lib/.
const VIA: Record<Via, true> = {
  feed: true, statuspage: true, betterstack: true, posthog: true, ohdear: true, google: true, slack: true, heroku: true, m365: true,
  azure: true, azuredevops: true, salesforce: true, apple: true, zendesk: true, algolia: true, adobe: true, amplitude: true, docusign: true,
};
const pastedFeed = z
  .strictObject({
    id: z.string(),
    name: text,
    url: address,
    page: address,
    category: text,
    domain: text.optional(),
    relay: z.boolean().optional(),
    health: z.boolean().optional(),
    via: z.enum(Object.keys(VIA) as Via[]).optional(),
  })
  // So a pasted feed cannot take the place of a catalogue service, or of another feed.
  .refine((f) => f.id === FEED + f.url);
// Zod leaves a key called __proto__ out of a record without a word; here it is refused, as any other bad key is.
const pins = z.preprocess((v) => (v && Object.hasOwn(v, "__proto__") ? null : v), z.record(service, z.array(text).max(L.parts).refine(once)));

// What a wall holds: Saved in lib/walls.ts, and nothing else. It comes from a browser and goes to other people's.
const Contents = z
  .strictObject({
    ids: z.array(z.string().refine(isService)).max(L.services).refine(once),
    custom: z.array(pastedFeed).max(L.feeds).refine((feeds) => once(feeds.map((f) => f.id))),
    pins: pins.optional(),
    order: z.array(service).max(L.services + L.feeds).refine(once).optional(),
  })
  .superRefine((w, c) => {
    const tooBig = (maximum: number) => c.addIssue({ code: "too_big", origin: "string", maximum, input: w });
    if (Object.values(w.pins ?? {}).flat().length > L.parts) tooBig(L.parts);
    if (new TextEncoder().encode(JSON.stringify(w)).length > L.bytes) tooBig(L.bytes);
  })
  .openapi("WallContents");
const Wall = z.object({ id: z.string(), name: z.string(), contents: Contents, version: z.number() }).openapi("Wall");
const name = z.string().max(1000);

// A wall's name as it is kept. Repaired and not refused, unlike an organization's: people already have walls with any
// name, or none, in their browsers. Control and line-break characters become spaces; characters that turn the text's
// direction, and halves of characters, go; spaces are made one and trimmed. What joins an emoji or two Persian letters
// stays. Cut to the longest allowed between whole characters as a person sees them, so that no emoji or flag is cut in
// two, and without a joiner left at the end.
const characters = new Intl.Segmenter();
const atEnd = /[\s\u200c\u200d]+$/u;
function cleanWallName(raw: string): string {
  const flat = raw.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").replace(/[\p{Bidi_Control}\p{Cs}]/gu, "").replace(/\s+/gu, " ").trim();
  let kept = "";
  let length = 0;
  for (const { segment } of characters.segment(flat)) {
    // A joiner after a letter belongs to that letter's character, and is not counted: it goes if the cut is after it.
    if (length + [...segment.replace(atEnd, "")].length > LIMITS.wallNameMax) break;
    length += [...segment].length;
    kept += segment;
  }
  return kept.replace(atEnd, "");
}
const version = z.number().int().positive();
// Every change says whose it is, so that one made by the last person at a computer is not saved as the next one's.
const userId = z.string().min(1).max(64);
const request = z.string().min(16).max(64);

// Why a request's body was refused, in one word the page can act on.
function refusal(issues: readonly { code?: string; path: PropertyKey[] }[]) {
  if (issues.some((i) => i.path[0] === "name")) return { status: 400, error: "invalid_name" } as const;
  return issues.every((i) => i.path[0] === "contents" && i.code === "too_big") ? ({ status: 413, error: "wall_too_big" } as const) : ({ status: 400, error: "invalid_wall" } as const);
}
function checked(r: { success: boolean; target: string; error?: { issues: readonly { code?: string; path: PropertyKey[] }[] } }, c: Context) {
  if (r.success || r.target !== "json") return;
  const { status, error } = refusal(r.error?.issues ?? []);
  return c.json({ error }, status);
}

const more = {
  409: json(Problem.extend({ wall: Wall.optional() }), "Changed by someone else since that version (wall_changed, with the wall as it is now), too many walls (too_many_walls), another person is signed in now than the one named (someone_else), or this person's role changed (changed_meanwhile)"),
  413: json(Problem, "The wall is too big to keep (wall_too_big), or the request is (too_large)"),
};
const routes = {
  list: route("get", `${org}/walls`, "Its walls with their contents, oldest first. Any member.", z.object({ walls: z.array(Wall) })),
  create: route("post", `${org}/walls`, "Keep a new wall. The same request again, by its id, gets the same answer and makes no second wall. Not a Viewer.", z.object({ ok: z.literal(true), id: z.string(), name: z.string(), version: z.number() }), z.strictObject({ userId, request, name, contents: Contents }), more),
  save: route(
    "post",
    `${org}/walls/{wallId}/save`,
    "Save a wall's name, its contents, or both, over the version this change started from. Not a Viewer.",
    z.object({ ok: z.literal(true), name: z.string(), version: z.number() }),
    z.strictObject({ userId, version, name: name.optional(), contents: Contents.optional() }).refine((b) => b.name !== undefined || b.contents !== undefined),
    more,
  ),
  remove: route("post", `${org}/walls/{wallId}/delete`, "Delete a wall, whatever its version. Not a Viewer.", Ok, z.strictObject({ userId })),
};

export function addWallRoutes(app: OpenAPIHono, { enter, refuse }: OrganizationKit) {
  app.openapi(routes.list, async (c) => {
    const e = await enter(c, c.req.valid("param").id, "read walls");
    if (e.no) return e.no;
    const r = await e.org.walls();
    return r.ok ? c.json({ walls: r.walls }, 200) : refuse(c, r);
  });

  // The log lines name the wall by its id only: names and feed addresses can be private.
  app.openapi(
    routes.create,
    async (c) => {
      const body = c.req.valid("json");
      const e = await enter(c, c.req.valid("param").id, "edit walls", { as: body.userId });
      if (e.no) return e.no;
      const name = cleanWallName(body.name);
      const r = await e.org.createWall(body.request, name, body.contents);
      if (!r.ok) return refuse(c, r);
      if (r.made) log("info", "wall_created", { organizationId: e.org.id, userId: e.who.userId, wallId: r.id });
      return c.json({ ok: true as const, id: r.id, name, version: r.version }, 200);
    },
    checked,
  );

  // Not logged: a page saves on every change.
  app.openapi(
    routes.save,
    async (c) => {
      const { id, wallId } = c.req.valid("param");
      const body = c.req.valid("json");
      const e = await enter(c, id, "edit walls", { as: body.userId });
      if (e.no) return e.no;
      const name = body.name === undefined ? undefined : cleanWallName(body.name);
      const r = await e.org.saveWall(wallId, body.version, { name, contents: body.contents });
      if (r.ok) return c.json({ ok: true as const, name: r.name, version: r.version }, 200);
      return "wall" in r ? c.json({ error: r.error, wall: r.wall }, 409) : refuse(c, r);
    },
    checked,
  );

  app.openapi(routes.remove, async (c) => {
    const { id, wallId } = c.req.valid("param");
    const e = await enter(c, id, "edit walls", { as: c.req.valid("json").userId });
    if (e.no) return e.no;
    const r = await e.org.deleteWall(wallId);
    if (!r.ok) return refuse(c, r);
    log("info", "wall_deleted", { organizationId: e.org.id, userId: e.who.userId, wallId });
    return c.json({ ok: true as const }, 200);
  });
}
