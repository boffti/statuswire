import catalog from "./catalog.json";

// `relay`: the page refuses browsers, so read it through our relay. `health`: it publishes a component summary.
export type Source = { id: string; name: string; url: string; page: string; category: string; domain?: string; relay?: boolean; health?: boolean };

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

// The rest comes from scripts/build-catalog.mjs, which finds and verifies feeds. Hand-checked entries win.
const key = (s: Source) => s.name.toLowerCase();
const taken = new Set(HAND.flatMap((h) => [h.id, key(h), new URL(h.page).hostname]));
export const POPULAR: Source[] = [
  ...HAND,
  ...(catalog as Source[]).filter((c) => !taken.has(c.id) && !taken.has(key(c)) && !taken.has(new URL(c.page).hostname)),
].sort((a, b) => a.name.localeCompare(b.name));

export const DEFAULT_IDS = ["github", "vercel", "cloudflare", "openai", "anthropic", "slack"];
