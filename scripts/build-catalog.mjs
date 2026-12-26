// Finds and verifies a status feed for every service in candidates.csv, then writes lib/catalog.json.
// Run: node scripts/build-catalog.mjs   (re-run any time; it only keeps what answers with a real feed)
// Check a few rows without writing anything: node scripts/build-catalog.mjs "Name" "Other name"
// Most status pages run on a few hosted platforms with predictable feed paths, so no per-vendor scraping is needed.
import { readFileSync, writeFileSync } from "node:fs";
import { vendorDocumented } from "./documented.mjs";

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

// robots.txt, read once per site. Only the rules for every agent ("*") apply to us. The longest matching rule wins.
const robots = new Map();
async function allowed(url) {
  const { origin, pathname } = new URL(url);
  if (!robots.has(origin)) {
    const r = await get(`${origin}/robots.txt`);
    const rules = [];
    let star = false; // the group being read applies to every agent
    let agents = false; // the line before was a user-agent line, so this one adds to the same group
    for (const line of (r.ok && !/<html/i.test(r.text) ? r.text : "").split("\n")) {
      const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
      if (!m) continue;
      const [key, value] = [m[1].toLowerCase(), m[2].trim()];
      if (key === "user-agent") {
        if (!agents) star = false;
        if (value === "*") star = true;
        agents = true;
        continue;
      }
      agents = false;
      if (star && value && (key === "allow" || key === "disallow")) rules.push([key, value]);
    }
    robots.set(origin, rules);
  }
  const match = (rule) => new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")).test(pathname);
  const hit = robots.get(origin).filter(([, rule]) => match(rule)).sort((a, b) => b[1].length - a[1].length || (a[0] === "allow" ? -1 : 1))[0];
  return !hit || hit[0] === "allow";
}

// robots.txt allows it, or the vendor documents or links it for machine reading (see documented.mjs).
const readable = async (url, page) => (await allowed(url)) || vendorDocumented(url, page);

// The vendor's own status page, for vendorDocumented: its origin and HTML.
async function pageOf(origin) {
  const r = (await allowed(`${origin}/`)) ? await get(`${origin}/`) : { ok: false, text: "" };
  return { origin, html: r.ok ? r.text : "" };
}

// A comment ends at its first "-->", so there is one way to read a run of them and a page that is not a feed fails fast.
const isFeed = (t) => /^\s*(<\?xml[^>]*>\s*)?(<\?xml-stylesheet[^>]*>\s*)?(<!--(?:(?!-->)[\s\S])*-->\s*)*<(rss|feed|rdf:RDF)[\s>]/i.test(t);
const feedTitle = (t) => (/<title[^>]*>(?:<!\[CDATA\[)?([^<\]]*)/i.exec(t)?.[1] ?? "").trim();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const read = (r) => ({ url: r.url, title: feedTitle(r.text), relay: r.cors !== "*", items: (r.text.match(/<(item|entry)[\s>]/g) ?? []).length });

// `at` is a host, a page address, or the feed itself. Returns the feed, or what the page offers instead.
async function findFeed(at) {
  const start = /^https?:\/\//.test(at) ? at : `https://${at}/`;
  const given = (await allowed(start)) ? await get(start, { origin: ORIGIN }) : { ok: false, text: "" };
  if (given.ok && isFeed(given.text)) return { ...read(given), page: new URL(given.url).origin };
  // Some pages refuse scripts on the front page but still serve their feed, so a failed front page isn't the end.
  const origin = given.ok ? new URL(given.url).origin : new URL(start).origin; // follow redirects once, so the stored URL is the final one
  const abs = (h) => new URL(h.replaceAll("&amp;", "&"), origin).href;
  const page = { origin, html: given.ok ? given.text : "" };
  // A page that advertises its feed wins: in its head, or as a same-site link that names a feed.
  const adv = [...given.text.matchAll(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/gi)].map((m) => /href=["']([^"']+)/i.exec(m[0])?.[1]).filter(Boolean).map(abs);
  const linked = [...given.text.matchAll(/<a[^>]+href=["']([^"'#]*(?:rss|atom|feed)[^"'#]*)["']/gi)].map((m) => abs(m[1])).filter((u) => new URL(u).origin === origin && !/feedback/i.test(u));
  // status.io pages link their feed from the page as /pages/<id>/rss. Their robots.txt disallows /pages/*, but the
  // page's own link makes it readable; a feed address the page does not link stays off limits.
  const statusio = [...given.text.matchAll(/\/pages\/[0-9a-f]{24}\/(?:rss|atom)/gi)].map((m) => abs(m[0]));
  const blocked = [];
  for (const url of [...new Set([...adv, ...statusio, ...linked, ...PATHS.map((p) => origin + p)])]) {
    if (!(await readable(url, page))) {
      if (statusio.includes(url)) blocked.push(url);
      continue;
    }
    const r = await get(url, { origin: ORIGIN });
    if (r.ok && isFeed(r.text)) return { ...read(r), page: origin, _page: page };
  }
  // No feed. A Statuspage page with its feeds switched off still answers with its summary file.
  const sumUrl = `${origin}/api/v2/summary.json`;
  const sum = (await readable(sumUrl, page)) ? await get(sumUrl) : { ok: false, text: "" };
  return { none: true, page: origin, ...(blocked.length && { blocked: blocked[0] }), ...(sum.ok && /"components"\s*:\s*\[/.test(sum.text) && { json: sumUrl }) };
}

async function lookup({ name, domain, category, host, page }) {
  const base = domain.split(".").at(-2);
  // A host we were told about is trusted. A guessed one must name the service in its feed title, to rule out squatters.
  const hosts = host ? [host] : [`status.${domain}`, `${base}status.com`, `www.${base}status.com`];
  let instead = null; // what a page with no feed offered: a feed robots.txt forbids, or JSON only
  for (const h of hosts) {
    const f = await findFeed(h);
    if (f.none) {
      if (f.blocked || f.json) instead ??= { name, page: f.page, blocked: f.blocked, json: f.json };
      continue;
    }
    const trusted = host || h === `status.${domain}`;
    if (!trusted && !slug(f.title).includes(slug(base)) && !slug(f.title).includes(slug(name))) continue;
    const sumUrl = `${f.page}/api/v2/summary.json`;
    const sum = (await readable(sumUrl, f._page ?? (await pageOf(f.page)))) ? await get(sumUrl, { origin: ORIGIN }) : { ok: false };
    const health = sum.ok && sum.cors === "*" && /"components"\s*:\s*\[\s*\{/.test(sum.text);
    return { id: slug(name), name, category, domain, url: f.url, page: page || f.page, ...(f.relay && { relay: true }), ...(health && { health: true }), _items: f.items, _title: f.title };
  }
  return instead && { instead };
}

const only = process.argv.slice(2);
const rows = readFileSync(new URL("./candidates.csv", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() && !l.startsWith("#"))
  .map((l) => l.split(",").map((x) => x.trim()))
  .map(([name, domain, category, host, page]) => ({ name, domain, category, host, page }))
  .filter((r) => !only.length || only.includes(r.name));

const found = [];
const missed = [];
const offered = [];
const queue = [...rows];
await Promise.all(
  Array.from({ length: 10 }, async () => {
    for (let r; (r = queue.shift()); ) {
      const hit = await lookup(r);
      if (hit?.instead) offered.push(hit.instead);
      (hit?.id ? found : missed).push(hit?.id ? hit : r.name);
      process.stderr.write(hit?.id ? "." : "x");
    }
  }),
);

// One entry per feed: several products can share a status page (and a guess can land on a parent company's).
const seen = new Set();
const catalog = found
  .sort((a, b) => rows.findIndex((r) => r.name === a.name) - rows.findIndex((r) => r.name === b.name))
  .filter((c) => !seen.has(c.url) && seen.add(c.url) && !seen.has(c.id) && seen.add(c.id));

const statusio = offered.filter((o) => o.blocked).sort((a, b) => a.name.localeCompare(b.name));
const json = offered.filter((o) => !o.blocked && o.json).sort((a, b) => a.name.localeCompare(b.name));
const report =
  catalog.map((c) => `${c.name}\t${c._items}\t${c._title}\t${c.url}`).join("\n") +
  `\n\nSTATUS.IO, FEED FORBIDDEN BY ROBOTS.TXT AND NOT LINKED FROM THE PAGE (${statusio.length}):\n${statusio.map((o) => `${o.name}\t${o.blocked}`).join("\n")}\n` +
  `\nJSON ONLY, FEEDS SWITCHED OFF (${json.length}):\n${json.map((o) => `${o.name}\t${o.json}`).join("\n")}\n` +
  `\nNOT FOUND (${missed.length - statusio.length - json.length}):\n${missed.filter((n) => !offered.some((o) => o.name === n)).sort().join(", ")}\n`;

if (only.length) {
  // A check of named rows: show what was found, change no file.
  console.log(JSON.stringify(catalog.map(({ _items, _title, ...c }) => ({ ...c, items: _items, title: _title })), null, 1));
  console.log(report.slice(report.indexOf("STATUS.IO")));
} else {
  writeFileSync(new URL("./catalog-report.txt", import.meta.url), report);
  writeFileSync(new URL("../lib/catalog.json", import.meta.url), JSON.stringify(catalog.map(({ _items, _title, ...c }) => c), null, 1) + "\n");
}
console.error(`\n${catalog.length} of ${rows.length} have a working feed (${catalog.filter((c) => c.health).length} with component health, ${catalog.filter((c) => c.relay).length} need the relay)`);
