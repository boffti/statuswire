// The parts of keeping an organization's walls that decide something: what of a wall is sent, whether it fits, joining
// two people's changes, taking in what the server has, and which of the browser's own walls to offer to copy. Pure, and
// checked by lib/account-walls.check.ts; lib/wall-sync.ts does the asking and the storing.
import { LIMITS } from "../server/limits.ts";
import { T } from "./accounts-text.ts";
import type { Source } from "./feeds.ts";
import { contents, type Copy, FIRST_NAME, isTexts, type Saved, type SavedWall, starter, type Wall, type Walls } from "./walls.ts";

const L = LIMITS.wall;
const FEED_KEYS = ["id", "name", "url", "page", "category", "domain", "relay", "health", "via"] as const;
const isService = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{1,64}$/.test(id) && id !== "constructor";
const unique = <T>(list: T[]) => [...new Set(list)];
const cut = (s: string) => s.slice(0, L.textLength).replace(/[\uD800-\uDBFF]$/, "");

// A wall as it is sent, always written the same way, so two that hold the same are the same text (same()). The server
// takes nothing else: no unknown keys, nothing twice, and nothing about a service or feed that is not on the wall. A
// feed goes by its address, which can hold a key, so one that was taken off must not travel along in `pins` or `order`.
export function prepare(w: SavedWall | Wall): SavedWall {
  const s: Saved = "contents" in w ? w.contents : contents(w);
  const feeds = new Map<string, Source>();
  for (const f of s.custom) {
    if (feeds.has(f.id)) continue;
    const kept = Object.fromEntries(FEED_KEYS.flatMap((k) => (f[k] === undefined ? [] : [[k, f[k]]]))) as Source;
    feeds.set(f.id, { ...kept, name: cut(String(f.name)) });
  }
  const ids = unique(s.ids).filter(isService);
  const on = new Set([...ids, ...feeds.keys()]);
  const pins = Object.entries(s.pins ?? {})
    .filter(([id, parts]) => on.has(id) && parts.length)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, parts]) => [id, unique(parts)]);
  const order = unique(s.order ?? []).filter((id) => on.has(id));
  return { name: cut(w.name), contents: { ids, custom: [...feeds.values()], ...(pins.length && { pins: Object.fromEntries(pins) }), ...(order.length && { order }) } };
}
export const text = (w: SavedWall | Wall) => JSON.stringify(prepare(w));
export const same = (a: SavedWall | Wall, b: SavedWall | Wall) => text(a) === text(b);

// Why a prepared wall cannot be saved, in words, or null. The limits are the server's own.
export function tooMuch({ contents: c }: SavedWall): string | null {
  if (c.custom.length > L.feeds) return T.walls.why.feeds(L.feeds);
  const isAddress = (u: unknown) => typeof u === "string" && /^https?:\/\//i.test(u) && u.length <= L.addressLength && URL.canParse(u);
  const bad = c.custom.find((f) => !isAddress(f.url) || !isAddress(f.page));
  if (bad) return T.walls.why.address(bad.name);
  if (Object.values(c.pins ?? {}).flat().length > L.parts) return T.walls.why.parts(L.parts);
  return new TextEncoder().encode(JSON.stringify(c)).length > L.bytes ? T.walls.why.big : null;
}

// Two people changed one wall. `base` is what both started from. What only one of them changed is kept; what both
// changed is `mine`, since it is saved last. Services and feeds count one by one, chosen parts per service, and the name
// and the order as a whole. Taking a service off is no change of the order.
export function merge(base: SavedWall, mine: SavedWall, theirs: SavedWall): SavedWall {
  const [b, m, t] = [base, mine, theirs].map((w) => prepare(w).contents);
  const differ = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y);

  // Parts I chose of a service that the other person took off: the last change wins, so it stays, with my parts.
  const chosen = (now: string[]) => now.filter((id) => differ(m.pins?.[id] ?? [], b.pins?.[id] ?? []));
  const both = (was: string[], now: string[], other: string[]) => unique([...other.filter((id) => now.includes(id) || !was.includes(id)), ...now.filter((id) => !was.includes(id)), ...chosen(now)]);
  const ids = both(b.ids, m.ids, t.ids);
  const byId = (s: Saved) => new Map(s.custom.map((f) => [f.id, f]));
  const [bf, mf, tf] = [byId(b), byId(m), byId(t)];
  const custom = both([...bf.keys()], [...mf.keys()], [...tf.keys()]).map((id) => (mf.has(id) && differ(mf.get(id), bf.get(id)) ? mf.get(id)! : (tf.get(id) ?? mf.get(id)!)));
  const pins = Object.fromEntries([...ids, ...custom.map((f) => f.id)].map((id) => [id, (differ(m.pins?.[id], b.pins?.[id]) ? m : t).pins?.[id] ?? []]));
  const mineOn = new Set([...m.ids, ...mf.keys()]);
  const moved = differ(m.order ?? [], (b.order ?? []).filter((id) => mineOn.has(id)));
  // prepare() takes what is no longer on the wall out of the parts and the order.
  return prepare({ name: mine.name !== base.name ? mine.name : theirs.name, contents: { ids, custom, pins, order: (moved ? m : t).order } });
}

// The starter wall nobody has touched. Not worth saving, and nothing to ask about.
// ponytail: one made by a version with other starter services looks touched. Keep the old lists if that is ever a bother.
export const isStarter = (w: Wall) => same(w, starter("", FIRST_NAME));
// An organization with no walls shows the starter wall, and it is saved at the first change to it, not before.
const onlyStarter = (c: Copy) => c.walls.length === 1 && !c.saved[c.walls[0].id] && !c.sent[c.walls[0].id] && isStarter(c.walls[0]);

// The walls with something the server does not have, or has not said that it has.
export const unsent = (c: Copy): Wall[] => (onlyStarter(c) ? [] : c.walls.filter((w) => c.sent[w.id] || !c.saved[w.id] || !same(w, c.saved[w.id])));
// Their names, and those of the walls deleted here and not there yet.
export const unsentNames = (c: Copy) => [...unsent(c).map((w) => w.name), ...c.gone.map((id) => (c.saved[id] ?? c.sent[id])?.name ?? "")];
// Why a wall cannot be sent, in words, or null. That there is no room is worked out from the walls there are, so it is
// over as soon as one is gone.
export const cannot = (c: Copy, w: Wall) => tooMuch(prepare(w)) ?? (!c.saved[w.id] && Object.keys(c.saved).length >= LIMITS.wallsPerOrganization ? T.walls.why.full(c.org.name, LIMITS.wallsPerOrganization) : null);

export type ServerWall = SavedWall & { id: string; version: number };
const asWall = (id: string, s: SavedWall): Wall => ({ ...s.contents, id, name: s.name });
const without = <V>(all: Record<string, V>, id: string): Record<string, V> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));

// The server took what was sent of a wall: from here on that is what both started from, whatever has been changed here
// since. The name comes back as the server keeps it. Shown at once if it was repaired, but not while it only lost a space
// at its end: someone may be typing the next word.
export function taken(c: Copy, id: string, answer: { id: string; version: number; name: string }): Copy {
  if (!c.sent[id]) return c;
  const { name, contents } = c.sent[id];
  const shown = answer.name === name.trim() ? name : answer.name;
  return {
    ...c,
    sent: without(c.sent, id),
    saved: { ...c.saved, [id]: { contents, name: shown, id: answer.id, version: answer.version } },
    walls: c.walls.map((w) => (w.id === id && w.name === name ? { ...w, name: shown } : w)),
  };
}
// The server has another version of a wall than this browser knew. What was changed here goes on top again: first what was
// sent and had no answer, which may or may not be in that version, then what was changed since. So something added, sent
// and taken off again stays off, and something that never arrived is not taken for removed by someone else.
function joined(c: Copy, id: string, theirs: ServerWall): Copy {
  const [was, sent] = [c.saved[id], c.sent[id]];
  const again = (w: Wall) => (sent ? merge(sent, prepare(w), merge(was, sent, theirs)) : merge(was, prepare(w), theirs));
  return { ...c, sent: without(c.sent, id), saved: { ...c.saved, [id]: theirs }, walls: c.walls.map((w) => (w.id === id ? asWall(id, again(w)) : w)) };
}
// Not there any more, and nothing of it waits for an answer.
export const forgotten = (c: Copy, id: string): Copy => ({ ...c, sent: without(c.sent, id), saved: without(c.saved, id), gone: c.gone.filter((g) => g !== id) });

// The copy after the server has said what it holds: some of its walls (`all` false), or every one. Changes not sent yet
// stay, on top of what is new there. A wall that is gone there was deleted by someone: it goes here too, unless it has
// changes of ours not sent yet; then it stays, as a new wall. `deleted` names both, for the page to say so. Walls come in
// the server's order, then the ones it does not have.
export function refreshed(before: Copy, list: ServerWall[], newId: () => string, all = true): { copy: Copy; deleted: { name: string; kept: boolean }[] } {
  let c = before;
  const local = new Map(Object.entries(c.saved).map(([id, s]) => [s.id, id]));
  // A new wall that was sent and has had no answer may be in the list, and nothing there says so: nothing new is taken in
  // until its answer has come.
  const waiting = Object.values(c.sent).some((s) => s.request);
  const there: string[] = [];
  for (const s of list) {
    const server = { ...prepare(s), id: s.id, version: s.version };
    const id = local.get(s.id) ?? s.id;
    if (!c.saved[id] && waiting) continue;
    if (!c.saved[id]) c = { ...c, saved: { ...c.saved, [id]: server } };
    else if (s.version !== c.saved[id].version) c = joined(c, id, server);
    if (!c.gone.includes(id) && !c.walls.some((w) => w.id === id)) c = { ...c, walls: [...c.walls, asWall(id, c.saved[id])] };
    there.push(id);
  }
  if (!all) return { copy: c, deleted: [] };

  const deleted: { name: string; kept: boolean }[] = [];
  const untouched = onlyStarter(before) && list.length > 0;
  const mine = c.walls.filter((w) => {
    if (there.includes(w.id)) return false;
    const was = c.saved[w.id];
    const kept = !was || !same(w, was);
    if (was) deleted.push({ name: w.name, kept });
    return kept && !(untouched && w.id === before.walls[0].id);
  });
  for (const id of Object.keys(c.saved)) if (!there.includes(id)) c = forgotten(c, id);
  const walls = [...there.flatMap((id) => c.walls.filter((w) => w.id === id)), ...mine];
  if (!walls.length) walls.push(starter(newId()));
  return { copy: { ...c, current: walls.some((w) => w.id === c.current) ? c.current : walls[0].id, walls }, deleted };
}

// What this browser remembers about copying its own walls, by organization id: those copied, and those the person said
// "Not now" about. Ids only.
export type Asked = Record<string, { copied?: string[]; later?: string[] }>;
export const isAsked = (x: unknown): x is Asked =>
  !!x && typeof x === "object" && Object.values(x).every((a: unknown) => !!a && typeof a === "object" && Object.values(a).every(isTexts));

// The browser's own walls that are not in the account yet. `orgs`: the ids of every organization the person is in, so a
// wall copied to one is not offered again in another.
export function toOffer(own: Walls | null, c: Copy, asked: Asked, orgs: string[]): Wall[] {
  const copied = new Set(orgs.flatMap((id) => asked[id]?.copied ?? []));
  const there = new Set(c.walls.map(text));
  return (own?.walls ?? []).filter((w) => !isStarter(w) && !copied.has(w.id) && !c.gone.includes(w.id) && !c.walls.some((x) => x.id === w.id) && !there.has(text(w)));
}

// Puts them on the copy, to be sent like any new wall, under the id they have in the browser: that is how asking again,
// in another tab or by a second click, finds nothing left to copy. What does not fit stays where it is, with the reason.
export function copyIn(c: Copy, offered: Wall[], current: string): { copy: Copy; copied: Wall[]; left: { wall: Wall; why: string }[] } {
  const empty = onlyStarter(c);
  const room = LIMITS.wallsPerOrganization - (empty ? 0 : c.walls.length);
  const copied: Wall[] = [];
  const left: { wall: Wall; why: string }[] = [];
  for (const w of offered) {
    const p = prepare(w);
    const why = tooMuch(p) ?? (copied.length >= room ? T.walls.why.full(c.org.name, LIMITS.wallsPerOrganization) : null);
    if (why) left.push({ wall: w, why });
    else copied.push({ ...p.contents, id: w.id, name: p.name });
  }
  if (!copied.length) return { copy: c, copied, left };
  const walls = empty ? copied : [...c.walls, ...copied];
  return { copy: { ...c, walls, current: !empty ? c.current : copied.some((w) => w.id === current) ? current : copied[0].id }, copied, left };
}
