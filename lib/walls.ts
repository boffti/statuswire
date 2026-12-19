// Several walls in one browser, in every mode. Everything that reads or writes them goes through this file.
// HIG-401: when walls are saved on a server, this module is the one seam that changes; the pages call only what it exports.
//
// `statuswire:walls` holds every wall and which one the wall page shows. `statuswire:v1`, the single wall that came
// before, is kept and rewritten with the current wall on every save, so an older copy of statuswire still opens the
// wall that was last current here. The first time this code finds v1 and no walls, v1 becomes the first wall, as is.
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

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const isSaved = (x: unknown): x is Saved => !!x && typeof x === "object" && Array.isArray((x as Saved).ids);
const isWall = (x: unknown): x is Wall => isSaved(x) && typeof (x as Wall).id === "string";
const starter = (id: string, name = FIRST_NAME): Wall => ({ ids: [...DEFAULT_IDS], custom: [], id, name });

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
export const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function saveWalls({ skipped = [], ...s }: Walls) {
  localStorage.setItem(WALLS_KEY, JSON.stringify({ ...s, walls: [...s.walls, ...skipped] }));
  localStorage.setItem(V1_KEY, JSON.stringify(contents(currentWall(s))));
}

export function loadWalls(): Walls {
  const { state, changed } = load(localStorage.getItem(V1_KEY), localStorage.getItem(WALLS_KEY), newId);
  if (changed) saveWalls(state);
  return state;
}

// Read, change, write: each change starts from what is stored now, so a page never writes back walls it read earlier.
// ponytail: two tabs editing the same wall still overwrite each other, last save wins, as with the single wall before.
// ponytail: a tab still running the code from before walls keeps writing only v1, and once walls exist v1 is never read
// again, so that tab's edits are lost. Ceiling: until that tab reloads. Fix if it matters: read v1 back when it changed.
export function change(f: (s: Walls) => Walls): Walls {
  const next = f(loadWalls());
  saveWalls(next);
  dispatchEvent(new Event(CHANGED));
  return next;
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
export function wallsSnapshot(): string {
  try {
    loadWalls();
    return localStorage.getItem(WALLS_KEY) ?? "";
  } catch {
    return "";
  }
}

// How many walls there are, without creating or migrating anything: for the sidebar's label.
export function wallCount(): number {
  try {
    return load(null, localStorage.getItem(WALLS_KEY), () => "").state.walls.length;
  } catch {
    return 1;
  }
}
