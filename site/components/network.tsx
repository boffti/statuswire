// The trust section's artifact: every connection statuswire can make, grouped by the feature that makes it.
// The technical notes come from outbound.json, the file `pnpm check` holds the code to. The plain words live here,
// and WHERE must name every address in that file: a new address there is a type error here until it has a row.
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Hint } from "@/components/wall";
import outbound from "../../outbound.json";

type Feature = { name: string; what: string; label?: string; extra?: string };

const ALWAYS = {
  wall: {
    name: "Your wall",
    what: "Loads the page from wherever your wall lives. Without an account, your walls stay in your browser.",
    label: "your wall's address",
    extra: "A copy you run with its server also fetches, for you, the status pages that refuse a browser, and keeps nothing.",
  },
  vendors: {
    name: "Vendor status pages",
    what: "Your browser reads each vendor's public status straight from its own page, about every two minutes.",
    label: "each vendor's status page",
    extra: "A plain request from your browser. The vendor sees it like any visit to its page.",
  },
  feed: {
    name: "The statuswire feed",
    what: "Gets every service's state and logo, so it sees which catalogue services are on your wall. A copy you run uses it only if you set it.",
  },
} satisfies Record<string, Feature>;

const OPTIONAL = {
  google: { name: "Google sign-in", what: "Sends Google's one-time code and gets back your name and email. The tokens aren't kept." },
  github: { name: "GitHub sign-in", what: "Swaps GitHub's one-time code for a token, reads your name and email once, and doesn't keep the token." },
  mail: { name: "Sign-in emails", what: "Sends your email address and the sign-in code to Amazon SES, or to the install's own mail server." },
  turnstile: { name: "Bot check", what: "Shows Cloudflare's check on the sign-in page, then confirms the answer with Cloudflare without your email or IP address." },
  views: {
    name: "Page-view counting",
    what: "Counts one page view with GoatCounter or Cloudflare, without cookies and without the services on your wall. This page and the hosted wall have GoatCounter on.",
  },
  alerts: {
    name: "Alerts to Slack or Discord",
    what: "Add to Slack or Add to Discord opens that service's own consent page. Your browser sends only the one-time code to the feed, which keeps the channel's webhook address.",
  },
} satisfies Record<string, Feature>;

type Where = keyof typeof ALWAYS | keyof typeof OPTIONAL | "never";

// ponytail: keyed by address so tsc fails when outbound.json gains or loses one; no runtime check needed.
const WHERE: Record<keyof typeof outbound, Where> = {
  "app.statuswire.foo": "wall",
  "feeds.statuswire.foo": "feed",
  "accounts.google.com": "google",
  "oauth2.googleapis.com": "google",
  "www.googleapis.com": "google",
  "github.com": "github",
  "api.github.com": "github",
  "email.us-east-1.amazonaws.com": "mail",
  "email.us-east-2.amazonaws.com": "mail",
  "challenges.cloudflare.com": "turnstile",
  "static.cloudflareinsights.com": "views",
  "gc.zgo.at": "views",
  "slack.com": "alerts",
  "hooks.slack.com": "never",
  "statuswire.foo": "never",
  "discord.com": "alerts",
  "www.w3.org": "never",
  "statuswire.example": "never",
  "0x7f.1": "never",
  "statuswire.invalid": "never",
  "evil.example": "never",
  "www.npmjs.com": "never",
  "claude.ai": "never",
  "status.stripe.com": "never",
};

const NOTES = outbound as Record<keyof typeof outbound, string>;
const hosts = (w: Where) => (Object.keys(WHERE) as (keyof typeof outbound)[]).filter((h) => WHERE[h] === w);

function Addresses({ id, feature }: { id: Where; feature?: Feature }) {
  const list = hosts(id);
  const label = feature?.label ?? (list.length > 1 ? `${list[0]} +${list.length - 1}` : list[0]);
  return (
    <Hint
      className="w-96 max-w-[calc(100vw-2rem)] gap-2.5"
      render={
        <Button variant="ghost" size="xs" className="-ml-2 h-auto max-w-full justify-start py-0.5 text-left font-mono font-normal wrap-anywhere whitespace-normal text-muted-foreground sm:h-auto">
          {label}
        </Button>
      }
    >
      {feature?.extra && <p className="text-secondary-foreground">{feature.extra}</p>}
      {list.map((h) => (
        <p key={h} className="text-secondary-foreground">
          <span className="block font-mono text-foreground">{h}</span>
          {NOTES[h]}
        </p>
      ))}
    </Hint>
  );
}

function Group({ title, features }: { title: string; features: Record<string, Feature> }) {
  return (
    <div>
      <h3 className="border-b px-4 pt-5 pb-3 text-[15px] font-medium sm:px-5">{title}</h3>
      <ul>
        {Object.entries(features).map(([id, f]) => (
          <li key={id} className="grid gap-x-8 gap-y-1.5 border-b px-4 py-5 sm:grid-cols-[260px_minmax(0,1fr)] sm:px-5">
            <div className="min-w-0">
              <p className="font-medium">{f.name}</p>
              <Addresses id={id as Where} feature={f} />
            </div>
            <p className="text-pretty text-secondary-foreground">{f.what}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SUMMARY = [
  [
    "Reads",
    [
      "Each vendor's public status page, straight from your browser.",
      "On the hosted wall, the statuswire feed too: every service's state in one request.",
      "It never signs in to a vendor account or changes anything there.",
    ],
  ],
  [
    "Stores",
    [
      "Your walls, in your browser. If you sign in, on the server of the wall you signed in to.",
      "No account and no cookie by default.",
      "A copy you run has accounts only if you turn sign-in on, kept in its own database. The hosted wall has sign-in, but takes no new accounts.",
    ],
  ],
  [
    "Sends",
    [
      "A copy you run sends nothing about you, and nothing to us, unless you turn something on.",
      "Sign-in, sign-in emails and the bot check happen only where they're turned on. On the hosted wall, only if you go to sign in.",
      "This site and the hosted wall count page views with GoatCounter, without cookies.",
    ],
  ],
] as const;

// Addresses a browser or the accounts server actually calls; the "Not a request" ones are only named.
const COUNT = Object.values(NOTES).filter((n) => !/not a request/i.test(n)).length;

export function NetworkPanel() {
  return (
    <div className="mt-14">
      <div className="grid gap-x-12 gap-y-12 md:grid-cols-3">
        {SUMMARY.map(([title, lines]) => (
          <div key={title} className="border-t pt-6">
            <h3 className="text-[clamp(22px,2vw,28px)] font-medium tracking-[-0.02em]">{title}</h3>
            <ul className="mt-5 space-y-4 text-[17px] leading-relaxed text-secondary-foreground">
              {lines.map((l) => (
                <li key={l} className="text-pretty">
                  {l}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Collapsible className="mt-14">
        <CollapsibleTrigger render={<Button variant="outline" />} className="group">
          Every address it contacts ({COUNT})
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden className="transition-transform duration-200 group-data-panel-open:rotate-180">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="mt-6 overflow-hidden rounded-xl border bg-card text-[15px] leading-relaxed">
            <Group title="Always" features={ALWAYS} />
            <Group title="Only if you turn it on" features={OPTIONAL} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-background/40 px-4 py-4 text-sm text-muted-foreground sm:px-5">
              <span>
                <code className="font-mono text-foreground">pnpm check</code> fails if the code names an address that isn&apos;t listed here.
              </span>
              <Hint
                className="w-96 max-w-[calc(100vw-2rem)] gap-2.5"
                render={
                  <Button variant="ghost" size="xs" className="-ml-2 font-normal text-muted-foreground underline decoration-dotted underline-offset-4">
                    {hosts("never").length} more are named but never contacted
                  </Button>
                }
              >
                {hosts("never").map((h) => (
                  <p key={h} className="text-secondary-foreground">
                    <span className="block font-mono text-foreground">{h}</span>
                    {NOTES[h]}
                  </p>
                ))}
              </Hint>
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
