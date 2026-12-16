import catalog from "./catalog.json" with { type: "json" };

// `relay`: the page refuses browsers, so read it through our relay. `health`: it publishes a component summary.
// `via`: how to read `url`. A feed unless it says otherwise (see lib/adapters.ts).
export type Source = { id: string; name: string; url: string; page: string; category: string; domain?: string; relay?: boolean; health?: boolean; via?: "feed" | "statuspage" | "betterstack" };

// Hand-checked entries, including pages whose feeds sit at unusual addresses (AWS, Google Cloud, GitLab, Slack).
const HAND: Source[] = [
  { id: "github", name: "GitHub", category: "Dev tools", url: "https://www.githubstatus.com/history.rss", page: "https://www.githubstatus.com" },
  { id: "gitlab", name: "GitLab", category: "Dev tools", url: "https://status.gitlab.com/pages/5b36dc6502d06804c08349f7/rss", page: "https://status.gitlab.com" },
  { id: "npm", name: "npm", category: "Dev tools", url: "https://status.npmjs.org/history.rss", page: "https://status.npmjs.org" },
  { id: "sentry", name: "Sentry", category: "Dev tools", url: "https://status.sentry.io/history.rss", page: "https://status.sentry.io" },
  { id: "vercel", name: "Vercel", category: "Hosting", url: "https://www.vercel-status.com/history.rss", page: "https://www.vercel-status.com" },
  { id: "netlify", name: "Netlify", category: "Hosting", url: "https://www.netlifystatus.com/history.rss", page: "https://www.netlifystatus.com" },
  { id: "render", name: "Render", category: "Hosting", url: "https://status.render.com/history.rss", page: "https://status.render.com" },
  { id: "fly", name: "Fly.io", category: "Hosting", url: "https://status.fly.io/history.rss", page: "https://status.fly.io" },
  { id: "supabase", name: "Supabase", category: "Hosting", url: "https://status.supabase.com/history.rss", page: "https://status.supabase.com" },
  { id: "cloudflare", name: "Cloudflare", category: "Cloud", url: "https://www.cloudflarestatus.com/history.rss", page: "https://www.cloudflarestatus.com" },
  { id: "aws", name: "AWS", category: "Cloud", url: "https://status.aws.amazon.com/rss/all.rss", page: "https://health.aws.amazon.com/health/status" },
  { id: "gcp", name: "Google Cloud", category: "Cloud", url: "https://status.cloud.google.com/en/feed.atom", page: "https://status.cloud.google.com" },
  { id: "openai", name: "OpenAI", category: "AI", url: "https://status.openai.com/history.rss", page: "https://status.openai.com" },
  { id: "anthropic", name: "Claude", category: "AI", url: "https://status.claude.com/history.rss", page: "https://status.claude.com" },
  { id: "slack", name: "Slack", category: "Communication", url: "https://slack-status.com/feed/rss", page: "https://slack-status.com" },
  { id: "discord", name: "Discord", category: "Communication", url: "https://www.discordstatus.com/history.rss", page: "https://www.discordstatus.com" },
  { id: "zoom", name: "Zoom", category: "Communication", url: "https://status.zoom.us/history.rss", page: "https://status.zoom.us" },
  { id: "figma", name: "Figma", category: "Design", url: "https://status.figma.com/history.rss", page: "https://status.figma.com" },
];

// Statuspage-hosted pages with feeds switched off. Their summary file still answers, so they are read from that.
const sp = (id: string, name: string, category: string, domain: string, host: string, relay = false): Source => ({
  id, name, category, domain, page: `https://${host}`, url: `https://${host}/api/v2/summary.json`, via: "statuspage", health: !relay, ...(relay && { relay }),
});
const SUMMARY: Source[] = [
  sp("airtable", "Airtable", "Productivity", "airtable.com", "status.airtable.com"),
  sp("appsflyer", "AppsFlyer", "Analytics", "appsflyer.com", "status.appsflyer.com"),
  sp("codemagic", "Codemagic", "Dev tools", "codemagic.io", "status.codemagic.io"),
  sp("dbtcloud", "dbt Cloud", "Data", "getdbt.com", "status.getdbt.com"),
  sp("dialpad", "Dialpad", "Communication", "dialpad.com", "status.dialpad.com"),
  sp("elevenlabs", "ElevenLabs", "AI", "elevenlabs.io", "status.elevenlabs.io"),
  sp("fivetran", "Fivetran", "Data", "fivetran.com", "status.fivetran.com", true),
  sp("godaddy", "GoDaddy", "Hosting", "godaddy.com", "status.godaddy.com"),
  sp("gusto", "Gusto", "HR", "gusto.com", "status.gusto.com"),
  sp("miro", "Miro", "Design", "miro.com", "status.miro.com"),
  sp("mistral", "Mistral", "AI", "mistral.ai", "status.mistral.ai", true),
  sp("quickbooks", "QuickBooks", "Payments", "intuit.com", "status.quickbooks.intuit.com"),
  sp("recurly", "Recurly", "Payments", "recurly.com", "status.recurly.com"),
  sp("shopify", "Shopify", "Commerce", "shopify.com", "www.shopifystatus.com"),
  sp("square", "Square", "Payments", "squareup.com", "www.issquareup.com"),
  sp("statuscake", "StatusCake", "Monitoring", "statuscake.com", "status.statuscake.com"),
  sp("zoominfo", "ZoomInfo", "Marketing", "zoominfo.com", "status.zoominfo.com"),
];

// Pages hosted on Better Stack. Its data file says outright whether a report is finished, where the feed leaves us guessing from words.
const BETTER = new Set(
  "codesandbox framer appwrite zeabur huggingface togetherai qdrant modal vapi turso polar strapi meilisearch betterstack plausible raycast tally apollo triggerdev".split(" "),
);
const viaPlatform = (c: Source): Source => (BETTER.has(c.id) ? { ...c, url: `${new URL(c.page).origin}/index.json`, via: "betterstack", relay: undefined } : c);

// The rest comes from scripts/build-catalog.mjs, which finds and verifies feeds. Hand-checked entries win.
const key = (s: Source) => s.name.toLowerCase();
const FIRST = [...HAND, ...SUMMARY];
const taken = new Set(FIRST.flatMap((h) => [h.id, key(h), new URL(h.page).hostname]));
export const POPULAR: Source[] = [
  ...FIRST,
  ...(catalog as Source[]).filter((c) => !taken.has(c.id) && !taken.has(key(c)) && !taken.has(new URL(c.page).hostname)).map(viaPlatform),
].sort((a, b) => a.name.localeCompare(b.name));

export const DEFAULT_IDS = ["github", "vercel", "cloudflare", "openai", "anthropic", "slack"];
