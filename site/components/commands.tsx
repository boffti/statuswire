"use client";

// Three things to copy: the commands that run your own wall (docs/docker.md), the feed's address with the answer it
// gives right now, and the badge and embed code the app's Copy badge and Copy embed code give for the wall above.
// Every snippet is the real one. The docker tab shows no output: a page cannot run it, so it does not pretend to.
// Vendor text inside the JSON is rendered as text only.
import { CheckIcon, CopyIcon, RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { POPULAR, type Source } from "@/lib/feeds";
import { LIVE } from "@/lib/live";
import NUMBERS from "@/lib/numbers.json";
import { cn } from "@/lib/utils";
import { encodeWall, shareLinks } from "@/lib/wall-link";
import type { Read, Snapshot } from "~/lib/feed";

const APP = "https://app.statuswire.foo";
const NUMBER = NUMBERS as Record<string, number>;
const CURRENT = `${LIVE}/v1/current.json`;
const DOCKER = [
  ["# get the code", "git clone https://github.com/boffti/statuswire && cd statuswire"],
  ["# build the image", "docker build -t statuswire ."],
  ["# run it, then open http://localhost:3000", "docker run -d --name statuswire -p 3000:3000 statuswire"],
] as const;

type Tab = "docker" | "curl" | "badge";
type Obj = Record<string, unknown>;

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <Button variant="ghost" size="xs" className="shrink-0 text-muted-foreground" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}>
      {done ? <CheckIcon className="text-sig-ok" strokeWidth={1.75} /> : <CopyIcon strokeWidth={1.5} />}
      <span className="max-sm:sr-only">{done ? "Copied" : label}</span>
    </Button>
  );
}

const Prompt = ({ children }: { children: React.ReactNode }) => (
  <span className="block">
    <span className="text-muted-foreground select-none">$ </span>
    <span className="text-foreground">{children}</span>
  </span>
);

// current.json is 969 services; the excerpt keeps GitHub and one service with an incident open, and says so.
function excerpt(body: Obj): { shown: unknown; note: string } {
  const all = Object.entries(body.vendors as Record<string, Obj>);
  const hot = all.find(([, v]) => v.state === "incident" && !v.unread);
  const pick = [all.find(([id]) => id === "github"), hot && ([hot[0], { ...hot[1], open: (hot[1].open as Obj[]).slice(0, 1) }] as [string, Obj])].filter((e): e is [string, Obj] => !!e);
  return { shown: { v: body.v, at: body.at, vendors: Object.fromEntries(pick) }, note: `${pick.length} of ${all.length} services shown` };
}

const STATE: Record<string, string> = { '"ok"': "text-sig-ok", '"incident"': "text-sig-down", '"maintenance"': "text-sig-maint" };
const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

// JSON, coloured only where a value is a "state", as everywhere else on the page colour means state.
function Json({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2)
    .split("\n")
    .map((l) => (l.length > 110 ? `${l.slice(0, 108)}…"` : l))
    .join("\n");
  const out: React.ReactNode[] = [];
  let last = 0;
  let prev = "";
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = !!m[2];
    out.push(
      <span key={m.index} className={key ? "text-secondary-foreground" : (prev === '"state"' && STATE[m[0]]) || "text-foreground"}>
        {key ? m[1] : m[0]}
      </span>,
    );
    if (key) out.push(m[2]);
    prev = key ? m[1] : "";
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <pre className="px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-muted-foreground">{out}</pre>;
}

const size = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
const PRE = "overflow-x-auto px-5 py-4 font-mono text-[13px] leading-[1.75] whitespace-pre";

// `snap` is the page's own read of current.json (site/lib/feed.ts), so showing it costs no request; `onReread` reads it again.
// `now` is the page's one-second clock.
type Props = { sources: Source[]; snap?: { now: Snapshot; read: Read }; now: number; failed: boolean; reading: boolean; onReread: () => void };

export function Commands({ sources, snap, now, failed, reading, onReread }: Props) {
  const [tab, setTab] = useState<Tab>("docker");

  // The top bar's "The feed" link lands here with the feed's tab open.
  useEffect(() => {
    const on = () => location.hash === "#feed" && setTab("curl");
    on();
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);


  // The badge for the first catalogue service on the wall above, as Copy badge writes it (components/walls.tsx copyBadge).
  const one = sources.find((s) => POPULAR.some((p) => p.id === s.id)) ?? POPULAR.find((p) => p.id === "github")!;
  const badge = `${LIVE}/v1/badge/${one.id}.svg`;
  const md = `[![${one.name} status](${badge})](${one.page || one.url})`;
  // The wall above as embed code, as Copy embed code writes it (lib/wall-link.ts shareLinks).
  const embed = shareLinks(encodeWall(sources.flatMap((s) => (s.id in NUMBER ? [NUMBER[s.id]] : []))), APP, "/").embed;
  const ex = snap ? excerpt(snap.now as unknown as Obj) : undefined;
  const doc = snap?.read;
  const copy = { docker: DOCKER.map(([, c]) => c).join("\n"), curl: `curl ${CURRENT}`, badge: md }[tab];

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-0">
        <div className="flex items-center gap-3 border-b pr-3 pl-2">
          <TabsList variant="underline" className="h-11 min-w-0 max-sm:overflow-x-auto max-sm:overflow-y-hidden">
            <TabsTab value="docker">Run it</TabsTab>
            <TabsTab value="curl">Read the feed</TabsTab>
            <TabsTab value="badge">Embed it</TabsTab>
          </TabsList>
          <span className="ml-auto">
            <Copy key={tab} text={copy} />
          </span>
        </div>

        <TabsPanel value="docker">
          <pre className={cn(PRE, "min-h-[300px]")}>
            {DOCKER.map(([note, cmd], i) => (
              <span key={cmd} className={cn("block", i > 0 && "mt-4")}>
                <span className="block text-muted-foreground">{note}</span>
                <Prompt>{cmd}</Prompt>
              </span>
            ))}
          </pre>
          <p className="border-t px-5 py-3 text-xs text-muted-foreground">
            Built this way the wall reads each status page from your browser. To read a feed service instead, build with{" "}
            <code className="font-mono text-foreground">--build-arg NEXT_PUBLIC_FEEDS_URL=…</code>
          </p>
        </TabsPanel>

        <TabsPanel value="curl">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-5 py-2.5 font-mono text-[12.5px] text-muted-foreground">
            <p className="min-w-0 break-all">
              <Prompt>curl {CURRENT}</Prompt>
            </p>
            <span className="ml-auto flex shrink-0 items-center gap-3 text-xs tabular-nums">
              {doc && (
                <>
                  <span className={doc.status === 200 ? "text-sig-ok" : "text-sig-down"}>{doc.status}</span>
                  <span>{size(doc.bytes)}</span>
                  <span>fetched {Math.max(0, Math.round((now - doc.at) / 1000))}s ago</span>
                </>
              )}
              <Button variant="ghost" size="icon-xs" aria-label="Fetch again" disabled={reading} onClick={onReread}>
                <RotateCwIcon strokeWidth={1.5} />
              </Button>
            </span>
          </div>
          <div className={cn("rail h-[360px] overflow-auto", !ex && "grid place-items-center")}>
            {ex ? <Json value={ex.shown} /> : <p className="text-sm text-muted-foreground">{failed ? "The feed could not be read just now. Try again in a minute." : "Fetching"}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-3 text-xs text-muted-foreground">
            <span>{ex ? `${ex.note}. No key, open to any website, script or AI agent.` : "\u00a0"}</span>
            <a href={CURRENT} target="_blank" rel="noopener" className="ml-auto underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground">
              Open the whole file
            </a>
          </div>
        </TabsPanel>

        <TabsPanel value="badge">
          <div className="min-h-[300px] px-5 py-4">
            <p className="text-xs text-muted-foreground">A live badge for a README, as Markdown</p>
            <pre className="mt-2 overflow-x-auto font-mono text-[13px] leading-[1.75] whitespace-pre-wrap break-all text-foreground">{md}</pre>
            <div className="mt-3 flex items-center gap-3 rounded-lg border bg-background px-4 py-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={badge} alt={`${one.name} status`} height={20} className="h-5 w-auto" />
              <span className="text-xs text-muted-foreground">drawn by the feed service now, updated about once a minute</span>
            </div>
            <div className="mt-8 flex items-center gap-3">
              <p className="text-xs text-muted-foreground">The wall above, as embed code for any page</p>
              <span className="ml-auto">
                <Copy text={embed} />
              </span>
            </div>
            <pre className="mt-2 font-mono text-[13px] leading-[1.75] whitespace-pre-wrap break-all text-foreground">{embed}</pre>
          </div>
        </TabsPanel>
      </Tabs>
    </div>
  );
}
