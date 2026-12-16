// Component health from Statuspage-style status pages (/api/v2/summary.json), read on demand from the browser.
// Pages that don't publish it, or don't allow cross-origin reads, simply have no health.

export type PartStatus = "ok" | "degraded" | "partial outage" | "outage" | "maintenance";
// A group carries how many of its children are affected (`hit` of `of`).
export type Part = { name: string; status: PartStatus; hit?: number; of?: number };
// `total`, `affected` and `maint` count the smallest parts (a group's children, not the group).
export type Health = { parts: Part[]; bad: Part[]; total: number; affected: number; maint: number };

const STATUS: Record<string, PartStatus> = {
  operational: "ok",
  degraded_performance: "degraded",
  partial_outage: "partial outage",
  major_outage: "outage",
  under_maintenance: "maintenance",
};

type Raw = { id?: unknown; name?: unknown; status?: unknown; group?: unknown; group_id?: unknown; position?: unknown };
const st = (c: Raw) => STATUS[String(c.status)] ?? "ok";

// Top-level entries only: a group stands in for its children, so Cloudflare is ~10 parts, not ~480 data centres.
export function parseHealth(json: unknown): Health | null {
  const raw = (json as { components?: Raw[] } | null)?.components;
  if (!Array.isArray(raw)) return null;
  const list = raw.filter((c) => typeof c.name === "string" && !/^visit /i.test(c.name));
  const leaves = list.filter((c) => !c.group);
  const parts = list
    .filter((c) => !c.group_id)
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
    .map((c): Part => {
      const kids = c.group ? list.filter((k) => k.group_id === c.id) : [];
      const hit = kids.filter((k) => st(k) !== "ok" && st(k) !== "maintenance").length;
      return { name: (c.name as string).trim(), status: st(c), ...(kids.length && { hit, of: kids.length }) };
    });
  if (!parts.length) return null;
  return {
    parts,
    bad: parts.filter((p) => p.status !== "ok"),
    total: leaves.length,
    affected: leaves.filter((c) => st(c) !== "ok" && st(c) !== "maintenance").length,
    maint: leaves.filter((c) => st(c) === "maintenance").length,
  };
}

// Statuspage feeds live at /history.rss or /history.atom; the summary sits beside them.
export function healthUrl(feedUrl: string): string | null {
  try {
    const u = new URL(feedUrl);
    return /^\/history\.(rss|atom)$/.test(u.pathname) ? `${u.origin}/api/v2/summary.json` : null;
  } catch {
    return null;
  }
}

const none = new Set<string>(); // don't keep asking pages that have no summary
// `page` is given when the catalogue has already verified that this status page publishes a summary.
export async function loadHealth(feedUrl: string, page?: string): Promise<Health | null> {
  const url = page ? `${new URL(page).origin}/api/v2/summary.json` : healthUrl(feedUrl);
  if (!url || none.has(url)) return null;
  try {
    const res = await fetch(url, { cache: "no-store" });
    const health = res.ok ? parseHealth(await res.json()) : null;
    if (!health) none.add(url);
    return health;
  } catch {
    none.add(url); // ponytail: a CORS block and a network blip look the same; a reload retries
    return null;
  }
}
