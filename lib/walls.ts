// Several walls, in every mode. Everything that reads or writes them goes through this file, and the pages call only
// what it exports. Signed out, or without accounts, they are this browser's own. Signed in, in Accounts mode, they are
// those of the organization that is open: this file then works on a copy of them (`statuswire:account-walls`, below),
// which lib/wall-sync.ts keeps in step with the server. The two are never mixed.
//
// `statuswire:walls` holds every wall and which one the wall page shows. `statuswire:v1`, the single wall that came
// before, is kept and rewritten with the current wall on every save, so an older copy of statuswire still opens the
// wall that was last current here. The first time this code finds v1 and no walls, v1 becomes the first wall, as is.
import { useState, useSyncExternalStore } from "react";
import { usedSignIn } from "./account-hint.ts";
import { DEFAULT_IDS, type Source } from "./feeds.ts";

// `pins`: per service, the parts this person depends on. The wall ignores the rest of that service.
// `order`: the person's own arrangement of the wall, as service ids. Absent until they move something.
export type Saved = { ids: string[]; custom: Source[]; pins?: Record<string, string[]>; order?: string[] };
export type Wall = Saved & { id: string; name: string };
// `skipped`: entries in the stored list this version cannot read (a newer version may have written them). They are
// not shown, and are written back after the walls that are, so nothing a newer version stored is lost.
export type Walls = { current: string; walls: Wall[]; skipped?: unknown[] };

export const V1_KEY = "statuswire:v1";
export const WALLS_KEY = "statuswire:walls";
export const FIRST_NAME = "My wall";
// Only in a build with Accounts mode; NEXT_PUBLIC_MODE is fixed at build time, so any other leaves out all that follows it.
const accounts = process.env.NEXT_PUBLIC_MODE === "accounts";

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const isSaved = (x: unknown): x is Saved => !!x && typeof x === "object" && Array.isArray((x as Saved).ids);
const isWall = (x: unknown): x is Wall => isSaved(x) && typeof (x as Wall).id === "string";
export const starter = (id: string, name = FIRST_NAME): Wall => ({ ids: [...DEFAULT_IDS], custom: [], id, name });

// The walls as stored, or as they start: the old single wall when there is one, otherwise a wall with the starter
// services (what a new browser has always got). `changed`: something had to be fixed or made, so it should be written;
// stored walls that need nothing are never rewritten. Keys this version does not know, on a wall or on the whole, are kept.
export function load(v1: string | null, walls: string | null, newId: () => string): { state: Walls; changed: boolean } {
  const parsed = parse(walls);
  const had = (parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}) as Partial<Walls>;
  const raw: unknown[] = Array.isArray(had.walls) ? had.walls : [];
  const skipped = raw.filter((w) => !isWall(w));
  const extra: Partial<Walls> = { ...had, skipped };
  if (!skipped.length) delete extra.skipped;
  const list = raw.filter(isWall);
  if (list.length) {
    // Only a missing list of pasted feeds or a missing name is filled in; everything else on a wall stays as it was.
    const fixed = list.map((w) => (Array.isArray(w.custom) && typeof w.name === "string" ? w : { ...w, custom: Array.isArray(w.custom) ? w.custom : [], name: typeof w.name === "string" ? w.name : FIRST_NAME }));
    const current = list.some((w) => w.id === had.current) ? had.current! : list[0].id;
    const changed = current !== had.current || fixed.some((w, i) => w !== list[i]);
    return { state: { ...extra, current, walls: fixed }, changed };
  }
  const old = parse(v1);
  const first: Wall = isSaved(old) ? { ...old, custom: Array.isArray(old.custom) ? old.custom : [], id: newId(), name: FIRST_NAME } : starter(newId());
  return { state: { ...extra, current: first.id, walls: [first] }, changed: true };
}

// A wall's own contents, without its id and name: what the wall page edits, and what goes into statuswire:v1.
export function contents(w: Wall): Saved {
  const rest: Partial<Wall> = { ...w };
  delete rest.id;
  delete rest.name;
  return rest as Saved;
}

export const find = (s: Walls, id: string) => s.walls.find((w) => w.id === id);
export const currentWall = (s: Walls) => find(s, s.current) ?? s.walls[0];
export const open = (s: Walls, id: string): Walls => (find(s, id) ? { ...s, current: id } : s);
export const create = (s: Walls, name: string, id: string): Walls => ({ ...s, walls: [...s.walls, { ids: [], custom: [], id, name }] });
export const rename = (s: Walls, id: string, name: string): Walls => ({ ...s, walls: s.walls.map((w) => (w.id === id ? { ...w, name } : w)) });
export const update = (s: Walls, id: string, saved: Saved): Walls => ({ ...s, walls: s.walls.map((w) => (w.id === id ? { ...saved, id, name: w.name } : w)) });

// The copy sits just after the wall it came from, and shares nothing with it.
export function duplicate(s: Walls, id: string, newId: string): Walls {
  const i = s.walls.findIndex((w) => w.id === id);
  if (i < 0) return s;
  const copy: Wall = { ...structuredClone(s.walls[i]), id: newId, name: `${s.walls[i].name.trim() || "Untitled wall"} copy` };
  return { ...s, walls: s.walls.toSpliced(i + 1, 0, copy) };
}

// Deleting the current wall makes the first one left current. Deleting the only wall leaves a new one with the starter
// services in its place, so the wall page always has a wall to show.
export function remove(s: Walls, id: string, newId: string): Walls {
  const walls = s.walls.filter((w) => w.id !== id);
  if (!walls.length) {
    const w = starter(newId);
    return { ...s, current: w.id, walls: [w] };
  }
  return { ...s, current: walls.some((w) => w.id === s.current) ? s.current : walls[0].id, walls };
}

// ---------- this browser ----------

// Not crypto.randomUUID: that needs a secure context, and a self-hosted copy may be served over plain http.
export const newId = () => `w${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(5, "0").slice(-5)}`;

export function saveWalls({ skipped = [], ...s }: Walls) {
  localStorage.setItem(WALLS_KEY, JSON.stringify({ ...s, walls: [...s.walls, ...skipped] }));
  localStorage.setItem(V1_KEY, JSON.stringify(contents(currentWall(s))));
}

// The browser's own.
function ownWalls(): Walls {
  const { state, changed } = load(localStorage.getItem(V1_KEY), localStorage.getItem(WALLS_KEY), newId);
  if (changed) saveWalls(state);
  return state;
}
// The browser's own walls, or the organization's while one is open here. null: not known yet which of the two, so a page
// shows neither.
export function loadWalls(): Walls | null {
  if (accounts) {
    const copy = shownCopy();
    if (copy !== "own") return copy && { current: copy.current, walls: copy.walls };
  }
  return ownWalls();
}

// Read, change, write: each change starts from what is stored now, so a page never writes back walls it read earlier.
// ponytail: two tabs editing the same wall still overwrite each other, last save wins, as with the single wall before.
// ponytail: a tab still running the code from before walls keeps writing only v1, and once walls exist v1 is never read
// again, so that tab's edits are lost. Ceiling: until that tab reloads. Fix if it matters: read v1 back when it changed.
export function change(f: (s: Walls) => Walls): Walls {
  // Read once: what is written goes back to the walls that were read, whoever's they are.
  const copy = accounts ? shownCopy() : "own";
  if (!copy) return { current: "", walls: [] };
  if (copy !== "own") {
    const next = f({ current: copy.current, walls: copy.walls });
    writeCopy(edited(copy, next));
    return next;
  }
  const next = f(ownWalls());
  saveWalls(next);
  dispatchEvent(new Event(CHANGED));
  return next;
}
// The copy after a change by the person at the page. Which wall is on screen is this browser's own choice, a Viewer's
// too; the rest a Viewer cannot change. A wall taken away is written down as deleted, if the server has it or may have it.
function edited(c: Copy, next: Walls): Copy {
  if (c.org.role === "viewer") return { ...c, current: next.current };
  const here = new Set(next.walls.map((w) => w.id));
  const gone = c.walls.filter((w) => !here.has(w.id) && (c.saved[w.id] || c.sent[w.id])).map((w) => w.id);
  return { ...c, leaving: undefined, current: next.current, walls: next.walls, gone: [...c.gone.filter((id) => !here.has(id)), ...gone] };
}

// For useSyncExternalStore: a change saved in this tab, or in another (the storage event).
const CHANGED = "statuswire:walls-changed";
export function onWalls(f: () => void) {
  addEventListener(CHANGED, f);
  addEventListener("storage", f);
  return () => (removeEventListener(CHANGED, f), removeEventListener("storage", f));
}
// The walls as stored, as one string, so it is the same value until something changes. Migrates first if it must.
// Storage the browser refuses (some private modes, blocked site data) reads as nothing stored, and nothing is saved.
// null: not known yet whose walls to show.
export function wallsSnapshot(): string | null {
  try {
    const all = loadWalls();
    if (!all) return null;
    return accounts && shownCopy() !== "own" ? JSON.stringify(all) : (localStorage.getItem(WALLS_KEY) ?? "");
  } catch {
    return "";
  }
}

// How many walls there are, without creating or migrating anything: for the sidebar's label.
export function wallCount(): number {
  try {
    const copy = accounts ? shownCopy() : "own";
    if (copy !== "own") return copy?.walls.length ?? 1;
    return load(null, localStorage.getItem(WALLS_KEY), () => "").state.walls.length;
  } catch {
    return 1;
  }
}

// ---------- the walls of an organization ----------

export const COPY_KEY = "statuswire:account-walls";

export type SavedWall = { name: string; contents: Saved };
// The organization's walls as this browser has them. `who`: the id of the person whose copy it is. `walls` is what the
// pages show and change. The rest is by this browser's id for a wall. `saved`: each wall as the server last had it, with
// the server's id and version; a wall that differs is still to be sent, and one not in it is still to be made. `sent`: what
// was sent and has had no answer yet, exactly as it was sent, with the id of the request for a new wall. `gone`: the walls
// deleted here and not there yet. `leaving`: until when the pages show no walls, because this person is on their way out.
export type Copy = {
  who: string;
  org: { id: string; name: string; role: string };
  current: string;
  walls: Wall[];
  saved: Record<string, SavedWall & { id: string; version: number }>;
  sent: Record<string, SavedWall & { request?: string }>;
  gone: string[];
  leaving?: number;
};

// What comes from storage or from the server is looked at whole before anything uses it. Damaged counts as absent.
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === "string";
export const isTexts = (x: unknown): x is string[] => Array.isArray(x) && x.every(isText);
const isEach = (x: unknown, is: (v: unknown) => boolean) => isObject(x) && Object.values(x).every(is);
const isSource = (x: unknown) => isObject(x) && [x.id, x.name, x.url, x.page, x.category].every(isText);
export const isContents = (x: unknown): x is Saved =>
  isObject(x) && isTexts(x.ids) && Array.isArray(x.custom) && x.custom.every(isSource) && (x.pins === undefined || isEach(x.pins, isTexts)) && (x.order === undefined || isTexts(x.order));
// An id is also a key of `saved` and `sent`: one like "constructor" would find something in any object.
const isWhole = (x: unknown): x is Wall => isObject(x) && isText(x.id) && !(x.id in {}) && isText(x.name) && isContents(x);
const isSavedWall = (x: unknown): boolean => isObject(x) && isText(x.name) && isContents(x.contents);
export const isServerWall = (x: unknown): x is SavedWall & { id: string; version: number } => isSavedWall(x) && isObject(x) && isText(x.id) && Number.isInteger(x.version);
function isCopy(x: unknown): x is Copy {
  if (!isObject(x) || !isObject(x.org) || ![x.who, x.current, x.org.id, x.org.name, x.org.role].every(isText)) return false;
  const walls = Array.isArray(x.walls) && x.walls.every(isWhole) ? x.walls : [];
  const ids = new Set(walls.map((w) => w.id));
  if (!walls.length || ids.size < walls.length || !isEach(x.saved, isServerWall) || !isEach(x.sent, isSavedWall) || !isTexts(x.gone)) return false;
  const sent = Object.entries(x.sent as Copy["sent"]).every(([id, s]) => (s.request === undefined ? Object.hasOwn(x.saved as object, id) : isText(s.request) && s.request !== ""));
  return sent && !x.gone.some((id) => ids.has(id));
}

// The copy as stored, whoever's it is: for lib/wall-sync.ts. Pages go through shownCopy().
// `unstored`: the copy of a tab whose storage is full or refused. It works from memory from then on.
// ponytail: until the page is loaded again, and a change not sent by then is lost; the line under the page says it is not
// saved. Its other tabs are to it like another computer. A new wall whose answer was lost can be made a second time by the
// page loaded next, which knows nothing of the first request: nothing is lost, and one of the two can be deleted.
let unstored: Copy | null = null;
let read: { raw: string; copy: Copy | null } | undefined;
export const readCopy = (): Copy | null => unstored ?? storedCopy();
export function storedCopy(): Copy | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(COPY_KEY);
  } catch {}
  if (!raw) return null;
  if (read?.raw !== raw) {
    const c = parse(raw);
    read = { raw, copy: isCopy(c) ? c : null };
  }
  return read.copy;
}
export function writeCopy(copy: Copy) {
  try {
    if (unstored) unstored = copy;
    else localStorage.setItem(COPY_KEY, JSON.stringify(copy));
  } catch {
    unstored = copy;
  }
  dispatchEvent(new Event(CHANGED));
}
// Whatever the key holds, readable or not.
export function dropCopy() {
  unstored = null;
  try {
    localStorage.removeItem(COPY_KEY);
  } catch {}
  dispatchEvent(new Event(CHANGED));
}

// Who this page load knows to be here, and which organization is open: only what /api/me said. undefined: it has not said
// yet. null: nobody is signed in. "unsaid": it could not be asked, so the copy is shown and changed for whoever is at this
// browser, as an app that works offline does, and nothing is sent before it has said.
export type Here = { who: string; org: string } | "unsaid" | null | undefined;
let here: Here;
export const whoIsHere = () => here;
export function setHere(now: Here) {
  if (here === now || (here && now && here !== "unsaid" && now !== "unsaid" && here.who === now.who && here.org === now.org)) return;
  here = now;
  dispatchEvent(new Event(CHANGED));
}
// The one gate. Everything a page shows, counts or changes of an organization's walls comes through here: the copy, if it
// is the one of the person and the organization that are here; "own" if the browser's own walls are the ones to show; null
// if neither is known to be right. Before /api/me has said anything, a browser nobody ever signed in on shows its own at
// once; a page that never asks (a view link, an embed) reads nothing of the copy.
function shownCopy(): Copy | "own" | null {
  if (here === undefined) return usedSignIn() ? null : "own";
  if (here === null) return "own";
  const c = readCopy();
  if (here === "unsaid") return c ? (isLeaving(c) ? null : c) : "own";
  return c && c.who === here.who && c.org.id === here.org && !isLeaving(c) ? c : null;
}
// For a minute, so that a page closed on the way out does not hide them for good. A change made after that ends it, and
// such a copy is not taken away unasked (leaving() in lib/wall-sync.ts).
export const LEAVING_MS = 60_000;
export function isLeaving(c: Copy): boolean {
  const left = (c.leaving ?? 0) - Date.now();
  return left > 0 && left <= LEAVING_MS;
}
export const copyShown = (): Copy | null => {
  const c = accounts ? shownCopy() : null;
  return c === "own" ? null : c;
};

// The name of the organization whose walls these are; null for the browser's own.
export const wallsOrganization = (): string | null => copyShown()?.org.name ?? null;
export const canEdit = (): boolean => copyShown()?.org.role !== "viewer";
// Whose walls the page shows. When it changes, whatever was open about a wall or a feed is about somebody else's.
const wallsScope = (): string => {
  const c = copyShown();
  return c ? `${c.who} ${c.org.id}` : "";
};
export const useWallsOrganization = () => useSyncExternalStore(onWalls, wallsOrganization, () => null);
const nobody = () => "";
// State about the walls that are shown: an open dialog or menu, and what it is about. It starts again when the person, the
// organization or (`about`) the wall changes, so that nothing opened for one is still there to press for the next.
// `at` is a key for what keeps its own; `still`: asked just before a change, whether they are the same even now.
export function useScoped<T>(initial: T, about = "", own = true) {
  const scope = own ? wallsScope : nobody;
  const at = `${useSyncExternalStore(onWalls, scope, nobody)} ${about}`;
  const [kept, set] = useState({ at, x: initial });
  return [kept.at === at ? kept.x : initial, (f: (x: T) => T) => set((k) => ({ at, x: f(k.at === at ? k.x : initial) })), at, () => `${scope()} ${about}` === at] as const;
}
// own: false on a view link or an embed, which has nothing to do with the person's walls.
export const useCanEdit = (own = true) => useSyncExternalStore(onWalls, own ? canEdit : anyone, anyone);
const anyone = () => true;

// The browser's own walls while the organization's are shown, for offering to copy them: those that can be read. A single
// wall from before there were several becomes a list here as it does on the wall page, so that it has one id for good.
export function browserWalls(): Walls | null {
  try {
    if (!localStorage.getItem(V1_KEY) && !localStorage.getItem(WALLS_KEY)) return null;
    const own = ownWalls();
    return { ...own, walls: own.walls.filter(isWhole) };
  } catch {
    return null;
  }
}
