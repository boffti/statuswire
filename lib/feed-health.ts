// The feed service's reading record (/v1/health.json, see docs/api.md in statuswire-feeds): how well each vendor's status
// page is being read. Kept apart from React so the sorting can be checked.

export type Status = "working" | "failing" | "stale";
export type VendorHealth = {
  status: Status;
  never_read?: true;
  reason?: string;
  failing_since?: string;
  last_failure?: { at: string; reason: string };
  readable?: number;
  since?: string;
};
export type Health = { v: 1; at: string; days: number; published?: string; totals: Record<Status, number>; vendors: Record<string, VendorHealth> };
export type Row = VendorHealth & { id: string; name: string };
export type SortKey = "name" | "status" | "failing" | "failure" | "readable";

// The reader publishes at least every 5 minutes. Much older and it has stopped, so nothing here is current.
export const STOPPED_MS = 15 * 60_000;
export const stopped = (h: Health, now: number) => !h.published || now - Date.parse(h.published) > STOPPED_MS;

// Not tried yet, as on every copy's first minutes and for a vendor just added: the service counts it as stale, but no
// read of it has failed.
export const untried = (v: VendorHealth) => !!v.never_read && !v.last_failure;

const RANK: Record<Status, number> = { stale: 0, failing: 1, working: 2 };
const time = (s?: string) => (s ? Date.parse(s) : undefined);
// Missing values sort last whichever way, so a blank never leads the table.
const by = (a: number | string | undefined, b: number | string | undefined, dir: 1 | -1) =>
  a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : (a < b ? -1 : 1) * dir;

// Status ascending is the default: the worst first, then the least readable.
export function sortRows(rows: Row[], key: SortKey, dir: 1 | -1): Row[] {
  const name = (a: Row, b: Row) => a.name.localeCompare(b.name);
  const cmp: Record<SortKey, (a: Row, b: Row) => number> = {
    name: (a, b) => name(a, b) * dir,
    status: (a, b) => by(RANK[a.status], RANK[b.status], dir) || by(a.readable, b.readable, 1) || name(a, b),
    failing: (a, b) => by(time(a.failing_since), time(b.failing_since), dir) || name(a, b),
    failure: (a, b) => by(time(a.last_failure?.at), time(b.last_failure?.at), dir) || name(a, b),
    readable: (a, b) => by(a.readable, b.readable, dir) || name(a, b),
  };
  return rows.toSorted(cmp[key]);
}

export async function loadHealth(base: string): Promise<Health> {
  const res = await fetch(`${base}/v1/health.json`);
  if (!res.ok) throw new Error(res.status === 404 ? "This feed service does not publish a reading record yet" : `The feed service answered ${res.status}`);
  const h = (await res.json()) as Health;
  if (h?.v !== 1 || typeof h.vendors !== "object") throw new Error("The reading record is in a form this page does not know");
  return h;
}
