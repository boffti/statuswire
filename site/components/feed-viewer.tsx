"use client";

// The feed section's artifact: the feed itself, fetched when you look at it. A short excerpt of each file, with
// its real size and age, so the code block on the page is the answer the curl line would get right now.
// Vendor text inside the JSON is rendered as text only.
import { RotateCwIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import { LIVE } from "@/lib/live";
import { cn } from "@/lib/utils";

type Doc = { status: number; bytes: number; at: number; body: Record<string, unknown> };
type Obj = Record<string, unknown>;
const FILES = ["current.json", "vendors.json", "vendors/github.json"] as const;
type Path = (typeof FILES)[number];

// What each file's excerpt keeps, and what it says it left out.
function excerpt(file: Path, body: Obj): { shown: unknown; note: string } {
  if (file === "current.json") {
    const all = Object.entries(body.vendors as Record<string, Obj>);
    const hot = all.find(([, v]) => v.state === "incident" && !v.unread);
    const pick = [all.find(([id]) => id === "github"), hot && ([hot[0], { ...hot[1], open: (hot[1].open as Obj[]).slice(0, 1) }] as [string, Obj])].filter(
      (e): e is [string, Obj] => !!e,
    );
    return { shown: { v: body.v, at: body.at, vendors: Object.fromEntries(pick) }, note: `${pick.length} of ${all.length} services shown` };
  }
  if (file === "vendors.json") {
    const all = body.vendors as Obj[];
    return { shown: { v: body.v, vendors: all.slice(0, 3) }, note: `3 of ${all.length} services shown` };
  }
  const all = body.incidents as Obj[];
  const first = all[0] && { ...all[0], updates: (all[0].updates as Obj[] | undefined)?.slice(0, 2) };
  return { shown: { v: body.v, at: body.at, id: body.id, state: body.state, incidents: first ? [first] : [] }, note: `${first ? 1 : 0} of ${all.length} incidents shown, with its first updates` };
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
      <span key={m.index} className={key ? "text-secondary-foreground" : ((prev === '"state"' && STATE[m[0]]) || "text-foreground")}>
        {key ? m[1] : m[0]}
      </span>,
    );
    if (key) out.push(m[2]);
    prev = key ? m[1] : "";
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <pre className="overflow-x-auto px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-muted-foreground">{out}</pre>;
}

const size = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);

export function FeedViewer() {
  const [file, setFile] = useState<Path>("current.json");
  const [docs, setDocs] = useState<Partial<Record<Path, Doc | "failed">>>({});
  const [now, setNow] = useState(0);

  const load = useCallback((f: Path) => {
    fetch(`${LIVE}/v1/${f}`, { cache: "no-store" })
      .then(async (res) => {
        const text = await res.text();
        const at = Date.now();
        setDocs((d) => ({ ...d, [f]: { status: res.status, bytes: new Blob([text]).size, at, body: JSON.parse(text) } }));
        setNow(at);
      })
      .catch(() => setDocs((d) => ({ ...d, [f]: "failed" })));
  }, []);

  useEffect(() => {
    if (!docs[file]) load(file);
  }, [file, docs, load]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const doc = docs[file];
  const ex = doc && doc !== "failed" ? excerpt(file, doc.body) : undefined;
  const url = `${LIVE}/v1/${file}`;

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Tabs value={file} onValueChange={(v) => setFile(v as Path)}>
        <div className="flex items-center gap-4 border-b pr-3 pl-2">
          <TabsList variant="underline" className="h-10 min-w-0 max-sm:overflow-x-auto max-sm:overflow-y-hidden">
            {FILES.map((f) => (
              <TabsTab key={f} value={f} className="font-mono text-[12.5px]">
                {f.replace("vendors/", "")}
              </TabsTab>
            ))}
          </TabsList>
          <Button variant="ghost" size="icon-sm" className="ml-auto shrink-0" aria-label="Fetch again" onClick={() => load(file)}>
            <RotateCwIcon strokeWidth={1.5} />
          </Button>
        </div>
      </Tabs>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-5 py-2.5 font-mono text-[12.5px] text-muted-foreground">
        <p className="min-w-0 break-all">
          <span className="select-none">$ </span>
          <span className="text-foreground">curl</span> {url}
        </p>
        <span className="ml-auto flex shrink-0 items-center gap-3 text-xs tabular-nums">
          {doc && doc !== "failed" && (
            <>
              <span className={doc.status === 200 ? "text-sig-ok" : "text-sig-down"}>{doc.status}</span>
              <span>{size(doc.bytes)}</span>
              <span>fetched {Math.max(0, Math.round((now - doc.at) / 1000))}s ago</span>
            </>
          )}
        </span>
      </div>
      <div className={cn("rail h-[420px] overflow-y-auto", !ex && "grid place-items-center")}>
        {ex ? (
          <Json value={ex.shown} />
        ) : (
          <p className="text-sm text-muted-foreground">{doc === "failed" ? "The feed could not be read just now. Try again in a minute." : "Fetching"}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-3 text-xs text-muted-foreground">
        <span>{ex?.note ?? "\u00a0"}</span>
        <a href={url} target="_blank" rel="noopener" className="ml-auto underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground">
          Open the whole file
        </a>
      </div>
    </div>
  );
}
