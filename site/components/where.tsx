"use client";

// "Put it where your team already looks": every place statuswire can go. PROTOTYPE: the same seven places in two layouts, with
// a switch to compare them. Keep one, then delete the other and the switch.
// Bento: a tile for each, all in view, and a button that opens the place at full size. On a phone or tablet the tiles are
// one row to swipe. One at a time: a list of the places beside the chosen one at full size.
// The drawings are placements.tsx and ask.tsx; the words are here, once, for both layouts.
import { CheckIcon, CopyIcon, Maximize2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsPrimitive, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Action, ActionSmall, checkCommand, STEP, Terminal, TerminalSmall } from "~/components/ask";
import type { Sets } from "~/components/live";
import { Chat, ChatSmall, Code, Phone, type Props, Readme, ReadmeSmall, Tv, Wiki, WikiSmall } from "~/components/placements";
import type { Snapshot } from "~/lib/feed";

type Place = {
  id: string;
  title: string;
  words: React.ReactNode;
  small: React.ReactNode;
  full: React.ReactNode;
  className?: string; // in the bento
  copy?: string;
  link?: [href: string, label: string];
};

function places(sets: Sets, now: Snapshot, rest: Omit<Props, "sources">): Place[] {
  const p = (k: keyof Sets): Props => ({ ...rest, sources: sets[k] });
  const asked = { sources: sets.cli, now };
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
      className: "lg:col-span-2",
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
      id: "terminal",
      title: "In your terminal",
      words: "Is it your build, or is it GitHub? One command asks. It needs Node.js 22 or newer, and no key or sign-up.",
      small: <TerminalSmall {...asked} />,
      full: <Terminal {...asked} />,
      copy: checkCommand(sets.cli),
      link: ["https://www.npmjs.com/package/statuswire", "On npm"],
    },
    {
      id: "ci",
      title: "In GitHub Actions",
      words: "One step warns you when a service your build needs has an incident, and checks again if the build fails. It fails your build only if you ask.",
      small: <ActionSmall />,
      full: <Action />,
      copy: STEP,
      link: ["https://github.com/boffti/statuswire-action", "On GitHub"],
    },
    {
      id: "readme",
      title: "In a README",
      words: "Open a service and select Copy badge. The line you paste shows as a live badge.",
      small: <ReadmeSmall {...p("readme")} />,
      full: <Readme {...p("readme")} />,
    },
    {
      id: "wiki",
      title: "In a wiki page",
      words: "Copy embed code in the menu. Some tools want just the address in it.",
      small: <WikiSmall {...p("doc")} />,
      full: <Wiki {...p("doc")} />,
      className: "lg:max-xl:col-span-2",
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

const Out = ({ link: [href, label] }: { link: [string, string] }) => (
  <a href={href} className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground">
    {label}
  </a>
);

function Bento({ list }: { list: Place[] }) {
  return (
    <ul
      className={cn(
        "grid gap-4 lg:grid-cols-3 xl:grid-cols-4",
        "max-lg:-mx-5 max-lg:snap-x max-lg:snap-mandatory max-lg:scroll-px-5 max-lg:auto-cols-[86%] max-lg:grid-flow-col max-lg:overflow-x-auto max-lg:px-5 max-lg:pb-3 sm:max-lg:auto-cols-[46%]",
      )}
    >
      {list.map((it) => (
        <li key={it.id} className={cn("flex min-w-0 snap-start flex-col overflow-hidden rounded-xl border bg-card", it.className)}>
          <div className="px-5 pt-4 text-[15px]">
            <div className="flex items-center gap-1">
              <h3 className="mr-auto font-medium">{it.title}</h3>
              {it.copy && <CopyIt text={it.copy} what={it.id === "ci" ? "Copy the step" : "Copy the command"} />}
              <Dialog>
                <DialogTrigger render={<Button variant="ghost" size="icon-xs" className="-mr-1.5 text-muted-foreground" aria-label={`${it.title}, full size`} />}>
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
            <p className="mt-1 max-w-[68ch] text-sm text-secondary-foreground">
              {it.words} {it.link && <Out link={it.link} />}
            </p>
          </div>
          <div className={cn("mt-4 min-h-[300px] flex-1 px-4", it.id === "phone" ? "h-[300px]" : "pb-4", it.id === "tv" && "flex min-h-0 flex-col justify-center")}>{it.small}</div>
        </li>
      ))}
    </ul>
  );
}

function OneAtATime({ list }: { list: Place[] }) {
  const [on, setOn] = useState(list[0].id);
  return (
    <Tabs value={on} onValueChange={(v) => setOn(v as string)} orientation="vertical" className="grid grid-cols-1 gap-x-12 gap-y-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <TabsPrimitive.List className="flex flex-col max-lg:-mx-5 max-lg:flex-row max-lg:gap-2 max-lg:overflow-x-auto max-lg:px-5 max-lg:pb-1 lg:border-t">
        {list.map((it) => (
          <TabsPrimitive.Tab
            key={it.id}
            value={it.id}
            className="cursor-pointer text-left text-[15px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-active:text-foreground max-lg:shrink-0 max-lg:rounded-full max-lg:border max-lg:px-3.5 max-lg:py-1.5 max-lg:text-sm max-lg:data-active:border-foreground lg:border-b lg:py-3.5"
          >
            <span className="font-medium">{it.title}</span>
            {it.id === on && <span className="mt-1 block text-sm text-secondary-foreground max-lg:hidden">{it.words}</span>}
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {list.map((it) => (
        <TabsPanel key={it.id} value={it.id} className="min-w-0 lg:min-h-[660px]">
          <p className="mb-5 text-sm text-secondary-foreground lg:hidden">{it.words}</p>
          <div className={cn(it.id === "chat" && "mx-auto max-w-[460px]", it.id === "wiki" && "mx-auto max-w-[760px]")}>{it.full}</div>
          {it.link && (
            <p className="mt-4 text-sm text-secondary-foreground">
              <Out link={it.link} />
            </p>
          )}
        </TabsPanel>
      ))}
    </Tabs>
  );
}

export function Where({ edge, sets, now, ...rest }: Omit<Props, "sources"> & { edge: string; sets?: Sets; now?: Snapshot }) {
  const [layout, setLayout] = useState("bento");
  const list = sets && now ? places(sets, now, rest) : undefined;
  return (
    <section id="where" className={cn(edge, "scroll-mt-4 border-t py-24")} aria-labelledby="where-title">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div>
          <h2 id="where-title" className="max-w-[20ch] text-[clamp(30px,4vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
            Put it where your team already looks
          </h2>
          <p className="mt-3 max-w-[56ch] text-secondary-foreground">A wall in each place the app can put it, live, each with the services a team would put there. And the same answer in your terminal and your CI.</p>
        </div>
        <Tabs value={layout} onValueChange={(v) => setLayout(v as string)} className="items-start">
          <span className="text-xs text-muted-foreground">Prototype: compare two layouts</span>
          <TabsList>
            <TabsTab value="bento">Bento</TabsTab>
            <TabsTab value="one">One at a time</TabsTab>
          </TabsList>
        </Tabs>
      </div>
      <div className="mt-10">{list && (layout === "bento" ? <Bento list={list} /> : <OneAtATime list={list} />)}</div>
    </section>
  );
}
