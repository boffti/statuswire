"use client";

// "Put it where your team already looks": every place statuswire can go, a tile for each, and a button that opens the
// place at full size. On a phone or tablet the tiles are one row to swipe.
// The drawings are placements.tsx, alerts.tsx and ask.tsx; the words are here.
import { CheckIcon, CopyIcon, Maximize2Icon, RotateCcwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Source } from "@/lib/feeds";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/wall";
import { Action, ActionSmall, checkCommand, Claude, ClaudeSmall, STEP, Terminal, TerminalSmall } from "~/components/ask";
import { ClipRun, usePlays } from "~/components/clip";
import { AlertFull, AlertSmall, type Told, useTold } from "~/components/alerts";
import type { Sets } from "~/components/live";
import { Chat, ChatSmall, Code, Phone, type Props, Readme, ReadmeSmall, Tv, Wiki, WikiSmall } from "~/components/placements";
import type { Snapshot } from "~/lib/feed";

type Place = {
  id: string;
  title: string;
  words: React.ReactNode;
  small: React.ReactNode;
  full: React.ReactNode;
  wide?: boolean; // two columns by one row in the bento: the words and what you paste beside what it turns into (WIDE in placements.tsx)
  copy?: string;
  link?: [href: string, label: string];
  brand?: string; // the app's own colour, for the whole tile, with white on it
  logo?: Source;
};

function places(sets: Sets, now: Snapshot, rest: Omit<Props, "sources">, told: Told | null | undefined, logos: { slack?: Source; discord?: Source; claude?: Source }): Place[] {
  const p = (k: keyof Sets): Props => ({ ...rest, sources: sets[k] });
  const asked = { sources: sets.cli, now };
  const alert = (to: "slack" | "discord" | "webhook") => ({
    small: <AlertSmall to={to} told={told} tick={rest.tick} />,
    full: <AlertFull to={to} told={told} tick={rest.tick} />,
    link: ["https://app.statuswire.foo/alerts", "Set up alerts"] as [string, string],
  });
  return [
    {
      id: "tv",
      title: "A TV in wall mode",
      words: (
        <>
          Turn on Wall mode in the menu, or add <Code>?wall</Code> to a view link: <Code>app.statuswire.foo/?wall#w=…</Code>. Only the tiles, scaled up with the screen, which it asks to keep awake.
        </>
      ),
      small: <Tv {...p("tv")} />,
      full: <Tv {...p("tv")} />,
    },
    {
      id: "phone",
      title: "Your phone",
      words: "Under 640 pixels wide the wall fits one screen: open incidents on top, the rest as tiles, icons or chips, as room allows.",
      small: <Phone {...p("phone")} small />,
      full: <Phone {...p("phone")} />,
    },
    {
      id: "chat",
      title: "In a chat",
      words: "Get view link in the menu. The link opens your wall, read-only.",
      small: <ChatSmall {...p("chat")} />,
      full: <Chat {...p("chat")} />,
    },
    {
      id: "readme",
      title: "In a README",
      words: "Open a service and select Copy badge. The line you paste shows as a live badge.",
      small: <ReadmeSmall {...p("readme")} />,
      full: <Readme {...p("readme")} />,
    },
    {
      id: "alerts",
      title: "In Slack",
      words: "Pick the services you depend on. When one opens, updates or resolves an incident, your channel gets a new message in the vendor\u2019s own words.",
      ...alert("slack"),
      brand: "border-[#4a154b] bg-[#4a154b] dark:border-[#6b3a6c]",
      logo: logos.slack,
    },
    {
      id: "claude",
      title: "In Claude",
      words: "Ask Claude: is it us, or them? The statuswire plugin is in Claude\u2019s plugin directory. It only reads, and needs no key.",
      small: <ClaudeSmall sources={sets.claude} now={now} />,
      full: <Claude sources={sets.claude} now={now} />,
      link: ["https://claude.ai/plugins/id/7eea8ed1-8491-4851-bdeb-684f65c70388%40anthropic-plugin-directory?via=directory", "Get the plugin"],
      brand: "border-[#ae5630] bg-[#ae5630]",
      logo: logos.claude,
    },
    {
      id: "discord",
      title: "In Discord",
      words: "One message, edited as the incident changes, and a short one when it ends. No account needed, and a test message goes first, so you know it works.",
      ...alert("discord"),
      brand: "border-[#5865f2] bg-[#5865f2]",
      logo: logos.discord,
    },
    {
      id: "terminal",
      title: "In your terminal",
      wide: true,
      words: "Is it your build, or is it GitHub? One command asks. It needs Node.js 22 or newer, and no key or sign-up.",
      small: <TerminalSmall {...asked} />,
      full: <Terminal {...asked} />,
      copy: checkCommand(sets.cli),
      link: ["https://www.npmjs.com/package/statuswire", "On npm"],
    },
    {
      id: "webhook",
      title: "Any other webhook",
      words: "The same incident as signed JSON, for your own code. Stop any time, from a link in the message.",
      ...alert("webhook"),
    },
    {
      id: "ci",
      title: "In GitHub Actions",
      wide: true,
      words: "One step warns you when a service your build needs has an incident, and checks again if the build fails. It fails your build only if you ask.",
      small: <ActionSmall />,
      full: <Action />,
      copy: STEP,
      link: ["https://github.com/boffti/statuswire-action", "On GitHub"],
    },
    {
      id: "wiki",
      title: "In a wiki page",
      wide: true,
      words: "Copy embed code in the menu. Some tools want just the address in it.",
      small: <WikiSmall {...p("doc")} />,
      full: <Wiki {...p("doc")} />,
    },
  ];
}

function CopyIt({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={done ? "Copied" : what} onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}>
      {done ? <CheckIcon className="text-sig-ok" strokeWidth={1.75} /> : <CopyIcon strokeWidth={1.5} />}
    </Button>
  );
}

const Out = ({ link: [href, label], white }: { link: [string, string]; white?: boolean }) => (
  <a href={href} className={cn("underline underline-offset-4", white ? "decoration-white/60 hover:decoration-white" : "decoration-border hover:text-foreground hover:decoration-foreground")}>
    {label}
  </a>
);

// The cards that play (clip.tsx).
const CLIPS = new Set(["chat", "alerts", "claude", "discord", "terminal", "ci"]);
const ink = (it: Place) => (it.brand ? "text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15 focus-visible:ring-white" : "text-muted-foreground");

function Card({ it }: { it: Place }) {
  const { ref, run, again } = usePlays();
  return (
    <li ref={ref} id={it.id === "alerts" ? "alerts" : undefined} style={{ "--area": it.id } as React.CSSProperties} className={cn("group/card flex scroll-mt-20 min-w-0 snap-start flex-col overflow-hidden rounded-xl border lg:[grid-area:var(--area)]", it.brand ? cn(it.brand, "text-white") : "bg-card", it.wide && "lg:grid lg:grid-cols-[42%_minmax(0,1fr)] lg:grid-rows-[auto_1fr]")}>
      <div className={cn("px-5 pt-4 text-[15px]", it.wide && "lg:pr-2")}>
        <div className="flex items-center gap-1">
          <h3 className="mr-auto flex items-center gap-2 font-medium">
            {it.logo && <Logo source={it.logo} small />}
            {it.title}
          </h3>
          {CLIPS.has(it.id) && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={cn("opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100 motion-reduce:hidden pointer-coarse:opacity-100", ink(it))}
              aria-label={`${it.title}, play again`}
              onClick={again}
            >
              <RotateCcwIcon strokeWidth={1.5} />
            </Button>
          )}
          {it.copy && <CopyIt text={it.copy} what={it.id === "ci" ? "Copy the step" : "Copy the command"} />}
          <Dialog>
            <DialogTrigger render={<Button variant="ghost" size="icon-xs" className={cn("-mr-1.5", ink(it))} aria-label={`${it.title}, full size`} />}>
              <Maximize2Icon strokeWidth={1.5} />
            </DialogTrigger>
            <DialogPopup className={it.id === "phone" || it.id === "chat" ? "max-w-xl" : "max-w-6xl"}>
              <DialogHeader>
                <DialogTitle>{it.title}</DialogTitle>
                <DialogDescription className="max-w-[70ch]">
                  {it.words} {it.link && <Out link={it.link} />}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>{it.full}</DialogPanel>
            </DialogPopup>
          </Dialog>
        </div>
        <p className={cn("mt-1 max-w-[68ch] text-sm", !it.brand && "text-secondary-foreground")}>
          {it.words} {it.link && <Out link={it.link} white={!!it.brand} />}
        </p>
      </div>
      <div className={cn("mt-4 min-h-[300px] min-w-0 flex-1 px-4 lg:min-h-28", it.id === "phone" ? "h-[300px]" : "pb-4", it.id === "tv" && "flex min-h-0 flex-col justify-center", it.wide && "lg:contents")}>
        <ClipRun value={run}>{it.small}</ClipRun>
      </div>
    </li>
  );
}

// The bento from 1024 pixels up: three columns, then four. Each place takes the room its drawing wants: the Slack channel is
// tall, the conversation is large, a command and its answer are wide, a badge is small. The order of the list in places()
// is the order on a phone and for a keyboard, so keep the two alike.
const AREAS = [
  "lg:[grid-template-areas:'tv_tv_phone'_'tv_tv_phone'_'alerts_claude_claude'_'alerts_claude_claude'_'alerts_terminal_terminal'_'discord_ci_ci'_'discord_chat_webhook'_'wiki_wiki_readme']",
  "xl:[grid-template-areas:'tv_tv_phone_chat'_'tv_tv_phone_readme'_'alerts_claude_claude_discord'_'alerts_claude_claude_discord'_'alerts_terminal_terminal_webhook'_'ci_ci_wiki_wiki']",
];

function Bento({ list }: { list: Place[] }) {
  return (
    <ul
      className={cn(
        "grid gap-4 lg:auto-rows-[minmax(236px,auto)] lg:grid-cols-3 xl:grid-cols-4",
        AREAS,
        "max-lg:-mx-5 max-lg:snap-x max-lg:snap-mandatory max-lg:scroll-px-5 max-lg:auto-cols-[86%] max-lg:grid-flow-col max-lg:overflow-x-auto max-lg:px-5 max-lg:pb-3 sm:max-lg:auto-cols-[46%]",
      )}
    >
      {list.map((it) => (
        <Card key={it.id} it={it} />
      ))}
    </ul>
  );
}

export function Where({ edge, sets, now, alerts, logos, ...rest }: Omit<Props, "sources"> & { edge: string; sets?: Sets; now?: Snapshot; alerts: Source[]; logos: { slack?: Source; discord?: Source; claude?: Source } }) {
  const [ref, told] = useTold(alerts, now);
  return (
    <section ref={ref} id="where" className={cn(edge, "scroll-mt-4 border-t py-24")} aria-labelledby="where-title">
      <h2 id="where-title" className="max-w-[20ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
        Put it where your team already looks
      </h2>
      <p className="mt-3 max-w-[60ch] text-pretty text-secondary-foreground">
        A wall in each place the app can put it, live, each with the services a team would put there. Alerts in your channel, and the same answers in your terminal, your CI and Claude.
      </p>
      <div className="mt-10">{sets && now && <Bento list={places(sets, now, rest, told, logos)} />}</div>
    </section>
  );
}
