// The catalog's one way in to "the wall": the wall the wall page shows now (lib/walls.ts), what is on it, and adding or
// taking off a service. Only that wall changes; the others in this browser are left alone.
import { DEFAULT_IDS, type Source } from "./feeds.ts";
import { loadFeed } from "./parse.ts";
import { change, contents, currentWall, loadWalls, type Saved, update } from "./walls.ts";

export type { Saved };

// Storage the browser refuses reads as the starter wall, as the wall page shows it.
export function readWall(): Saved {
  try {
    return contents(currentWall(loadWalls()));
  } catch {
    return { ids: DEFAULT_IDS, custom: [] };
  }
}
// The current wall's name, for pages that act on it; null with only one wall, where "your wall" says enough.
export function wallName(): string | null {
  try {
    const all = loadWalls();
    return all.walls.length > 1 ? currentWall(all).name.trim() || "Untitled wall" : null;
  } catch {
    return null;
  }
}
export const writeWall = (s: Saved) => void change((w) => update(w, w.current, s));

export const onWall = (s: Saved, id: string) => s.ids.includes(id) || s.custom.some((c) => c.id === id);

// A catalogue vendor on or off. Taking one off clears what the wall kept about it, as the wall's own remove does.
export function withVendor(s: Saved, id: string, on: boolean): Saved {
  if (on) return s.ids.includes(id) ? s : { ...s, ids: [...s.ids, id] };
  return { ...s, ids: s.ids.filter((i) => i !== id), custom: s.custom.filter((c) => c.id !== id), pins: { ...s.pins, [id]: [] }, order: s.order?.filter((i) => i !== id) };
}
export const withCustom = (s: Saved, c: Source): Saved => (onWall(s, c.id) ? s : { ...s, custom: [...s.custom, c] });

// A pasted feed, checked the way the wall's Add services picker checks it: it has to read as a feed before it is kept.
// ponytail: the same steps as submitCustom in app/page.tsx, repeated so the wall file is left alone while HIG-415 works there.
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
