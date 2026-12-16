// Finds and verifies a status feed for every service in candidates.csv, then writes lib/catalog.json.
// Run: node scripts/build-catalog.mjs   (re-run any time; it only keeps what answers with a real feed)
// Most status pages run on a few hosted platforms with predictable feed paths, so no per-vendor scraping is needed.
import { readFileSync, writeFileSync } from "node:fs";

const UA = "statuswire-catalog-check";
const PATHS = ["/history.rss", "/feed.rss", "/history.atom", "/feed.atom", "/rss", "/feed", "/feed/rss", "/feed.xml", "/rss.xml", "/index.xml", "/updates.rss"];
const ORIGIN = "https://statuswire.example"; // any foreign origin, to see whether browsers may read the feed directly

async function get(url, headers = {}) {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    return { ok: res.ok, url: res.url, cors: res.headers.get("access-control-allow-origin"), text: res.ok ? (await res.text()).slice(0, 400_000) : "" };
  } catch {
    return { ok: false, url, cors: null, text: "" };
  }
}

const isFeed = (t) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(rss|feed|rdf:RDF)[\s>]/i.test(t);
const feedTitle = (t) => (/<title[^>]*>(?:<!\[CDATA\[)?([^<\]]*)/i.exec(t)?.[1] ?? "").trim();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

async function findFeed(host) {
  const home = await get(`https://${host}/`);
  // Some pages refuse scripts on the front page but still serve their feed, so a failed front page isn't the end.
  const origin = home.ok ? new URL(home.url).origin : `https://${host}`; // follow redirects once, so the stored URL is the final one
  // A page that advertises its feed wins; otherwise try the paths the common platforms use.
  const adv = [...home.text.matchAll(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/gi)]
    .map((m) => /href=["']([^"']+)/i.exec(m[0])?.[1])
    .filter(Boolean)
    .map((h) => new URL(h.replaceAll("&amp;", "&"), origin).href);
  for (const url of [...adv, ...PATHS.map((p) => origin + p)]) {
    const r = await get(url, { origin: ORIGIN });
    if (r.ok && isFeed(r.text)) return { url: r.url, page: origin, title: feedTitle(r.text), relay: r.cors !== "*", items: (r.text.match(/<(item|entry)[\s>]/g) ?? []).length };
  }
  return null;
}

async function lookup({ name, domain, category, host }) {
  const base = domain.split(".").at(-2);
  // A host we were told about is trusted. A guessed one must name the service in its feed title, to rule out squatters.
  const hosts = host ? [host] : [`status.${domain}`, `${base}status.com`, `www.${base}status.com`];
  for (const h of hosts) {
    const f = await findFeed(h);
    if (!f) continue;
    const trusted = host || h === `status.${domain}`;
    if (!trusted && !slug(f.title).includes(slug(base)) && !slug(f.title).includes(slug(name))) continue;
    const sum = await get(`${f.page}/api/v2/summary.json`, { origin: ORIGIN });
    const health = sum.ok && sum.cors === "*" && /"components"\s*:\s*\[\s*\{/.test(sum.text);
    return { id: slug(name), name, category, domain, url: f.url, page: f.page, ...(f.relay && { relay: true }), ...(health && { health: true }), _items: f.items, _title: f.title };
  }
  return null;
}

const rows = readFileSync(new URL("./candidates.csv", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((l) => l.split(",").map((x) => x.trim()))
  .map(([name, domain, category, host]) => ({ name, domain, category, host }));

const found = [];
const missed = [];
const queue = [...rows];
await Promise.all(
  Array.from({ length: 10 }, async () => {
    for (let r; (r = queue.shift()); ) {
      const hit = await lookup(r);
      (hit ? found : missed).push(hit ?? r.name);
      process.stderr.write(hit ? "." : "x");
    }
  }),
);

// One entry per feed: several products can share a status page (and a guess can land on a parent company's).
const seen = new Set();
const catalog = found
  .sort((a, b) => rows.findIndex((r) => r.name === a.name) - rows.findIndex((r) => r.name === b.name))
  .filter((c) => !seen.has(c.url) && seen.add(c.url) && !seen.has(c.id) && seen.add(c.id));

writeFileSync(new URL("./catalog-report.txt", import.meta.url), catalog.map((c) => `${c.name}\t${c._items}\t${c._title}\t${c.url}`).join("\n") + `\n\nNOT FOUND (${missed.length}):\n${missed.sort().join(", ")}\n`);
writeFileSync(new URL("../lib/catalog.json", import.meta.url), JSON.stringify(catalog.map(({ _items, _title, ...c }) => c), null, 1) + "\n");
console.error(`\n${catalog.length} of ${rows.length} have a working feed (${catalog.filter((c) => c.health).length} with component health, ${catalog.filter((c) => c.relay).length} need the relay)`);
