// The catalog's one way in to "the wall": what is on it, and adding or taking off a service. Same browser storage, key
// and shape as the wall's own (STORE_KEY and Saved in app/page.tsx), so a change here shows on the wall on return.
// ponytail: one wall per browser. When there are several (HIG-415), point readWall/writeWall at the chosen wall here;
// nothing else in the catalog knows where the wall is kept.
// ponytail: the wall page does not listen for changes from other tabs, so a wall left open in one tab writes its own copy
// back on its next change and drops what the catalog added meanwhile. The catalog does listen. Fix on the wall side (HIG-415).
import { DEFAULT_IDS, type Source } from "./feeds.ts";
import { loadFeed } from "./parse.ts";

export const STORE_KEY = "statuswire:v1";
export type Saved = { ids: string[]; custom: Source[]; pins?: Record<string, string[]>; order?: string[] };

// As the wall reads it: nothing saved yet (or something unreadable) is the starter wall.
export function readWall(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "") as Saved;
    return { ...s, ids: s.ids ?? [], custom: s.custom ?? [] };
  } catch {
    return { ids: DEFAULT_IDS, custom: [] };
  }
}
export const writeWall = (s: Saved) => localStorage.setItem(STORE_KEY, JSON.stringify(s));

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
