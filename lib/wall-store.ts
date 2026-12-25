// The catalog's one way in to the walls (lib/walls.ts): what is on each, and adding a service to one of
// them or taking it off. Only the wall that is named changes, and which wall is active stays as it is.
import type { Source } from "./feeds.ts";
import { loadFeed } from "./parse.ts";
import { change, contents, currentWall, find, loadWalls, type Saved, update, type Wall, type Walls } from "./walls.ts";

export type { Saved };

export const titleOf = (w: Wall) => w.name.trim() || "Untitled wall";
// The current wall's name, for pages that act on it; null with only one wall, where "your wall" says enough.
export function wallName(): string | null {
  try {
    const all = loadWalls();
    return all && all.walls.length > 1 ? titleOf(currentWall(all)) : null;
  } catch {
    return null;
  }
}
// Starts from what is stored now, so a change made on a wall in another tab is kept.
export const changeWall = (id: string, f: (s: Saved) => Saved): Walls =>
  change((all) => {
    const w = find(all, id);
    return w ? update(all, id, f(contents(w))) : all;
  });

export const onWall = (s: Saved, id: string) => s.ids.includes(id) || s.custom.some((c) => c.id === id);

// A catalogue vendor on or off, and any service off. Taking one off leaves nothing of it on the wall: a pasted feed goes
// by its address, which can hold a key, so an empty entry left behind would still show it to whoever gets the wall.
export function withVendor(s: Saved, id: string, on: boolean): Saved {
  if (on) return s.ids.includes(id) ? s : { ...s, ids: [...s.ids, id] };
  const pins = s.pins && Object.fromEntries(Object.entries(s.pins).filter(([i]) => i !== id));
  return { ...s, ids: s.ids.filter((i) => i !== id), custom: s.custom.filter((c) => c.id !== id), ...(pins && { pins }), ...(s.order && { order: s.order.filter((i) => i !== id) }) };
}
export const withCustom = (s: Saved, c: Source): Saved => (onWall(s, c.id) ? s : { ...s, custom: [...s.custom, c] });
// Either kind on or off: a pasted feed is kept whole on its wall, a catalogue vendor by its id.
export const withSource = (s: Saved, p: Source, on: boolean): Saved => (on && p.category === "Custom" ? withCustom(s, p) : withVendor(s, p.id, on));
// Back on after being taken off, with the chosen parts and the place in the order it had then (`was`).
export const putBack = (s: Saved, p: Source, was: Saved): Saved => ({ ...withSource(s, p, true), ...(was.pins?.[p.id] && { pins: { ...s.pins, [p.id]: was.pins[p.id] } }), ...(was.order && { order: was.order }) });
// Every pasted feed on any of the walls, once each.
export const customOf = (walls: Wall[]): Source[] => [...new Map(walls.flatMap((w) => w.custom).map((c) => [c.id, c])).values()];

// A pasted feed has to read as a feed before it is kept.
export async function checkFeed(url: string, name: string): Promise<Source> {
  const u = new URL(url.trim());
  const feed = await loadFeed(u.href);
  const label = name.trim() || feed.title.replace(/\s*[-–|].*$/, "") || u.hostname;
  return { id: `custom:${u.href}`, name: label, url: u.href, page: u.origin, category: "Custom" };
}

// What a vendor goes by on the web: its own domain where the catalogue knows it, else its status page's host.
export const siteOf = (p: Source) => p.domain ?? new URL(p.page).hostname.replace(/^www\./, "");

// The catalogue as the page lists it: by name, category or domain, in one category or all of them.
export function findVendors<T extends Source>(list: T[], q: string, category: string): T[] {
  const needle = q.trim().toLowerCase();
  return list.filter((p) => (category === "all" || p.category === category) && (!needle || `${p.name} ${p.category} ${siteOf(p)}`.toLowerCase().includes(needle)));
}
