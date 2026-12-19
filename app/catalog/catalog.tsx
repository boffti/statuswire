"use client";

// The whole catalogue, to search and add from: every vendor with its logo, category and (with a feed service) what its
// page says now, whether it is on the wall, and a box for pasting any feed. Changes go through lib/wall-store.ts only.
// Reads: the bundled catalogue, this browser's wall, and with NEXT_PUBLIC_FEEDS_URL set the feed service's current.json
// and logos (the same files the wall reads). Stores: the wall, in this browser. Sends: a pasted feed address is read
// to check it, exactly as the wall's own picker does.
import { CheckIcon, RssIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastManager } from "@/components/ui/toast";
import { LABEL, Logo, Signal } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { LIVE, loadSeeds } from "@/lib/live";
import { currentState, type State } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { checkFeed, findVendors, onWall, readWall, type Saved, siteOf, STORE_KEY, withCustom, withVendor, writeWall } from "@/lib/wall-store";

const CATEGORIES = Object.entries(Object.groupBy(POPULAR, (p) => p.category))
  .map(([c, l]) => ({ value: c, label: c, n: l!.length }))
  .sort((a, b) => a.label.localeCompare(b.label));
const SHOW = [
  { value: "all", label: `All categories` },
  ...CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
];
const STEP = 100; // rows drawn at a time; more join as the list scrolls near its end
const LEAD = 20; // rows before the end of what is drawn at which the next STEP is added

export function Catalog() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [states, setStates] = useState<Record<string, State> | null>(null); // null: no reading (no feed service, or not yet)
  const search = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLTableRowElement>(null); // a row LEAD from the end of what is drawn, to fetch more early
  const end = useRef<HTMLParagraphElement>(null); // the last row, for a jump straight to the end that skips `more`

  // The wall as stored, and again if another tab (the wall itself) changes it.
  useEffect(() => {
    const load = () => setSaved(readWall());
    load();
    const on = (e: StorageEvent) => e.key === STORE_KEY && load();
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  // Each change starts from what is stored now, so one made on the wall in another tab is kept.
  const change = (f: (s: Saved) => Saved) => {
    const next = f(readWall());
    writeWall(next);
    setSaved(next);
  };

  const addFeed = (c: Source) => change((s) => withCustom(s, c));

  useEffect(() => {
    if (!LIVE) return;
    // Without a fresh snapshot (`at` absent, or too old to use: `feeds` empty) nothing was read, so nothing is said.
    loadSeeds().then(({ feeds, at }) => at && Object.keys(feeds).length && setStates(Object.fromEntries(Object.entries(feeds).map(([id, f]) => [id, currentState(f)]))));
  }, []);

  // "/" jumps to the search box, as on most catalogues.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || t.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // Typing stays quick however long the list: the filtering waits behind the keystroke, and only the first rows are drawn.
  const needle = useDeferredValue(q);
  const list = useMemo(() => findVendors([...(saved?.custom ?? []), ...POPULAR], needle, category), [saved?.custom, needle, category]);
  // How many rows are drawn, counted afresh for each search: a new search starts again at the top.
  const key = `${category}\n${needle}`;
  const [paged, setPaged] = useState({ key, n: STEP });
  const shown = paged.key === key ? paged.n : STEP;
  useEffect(() => {
    const els = [more.current, end.current].filter((el) => el !== null);
    if (!els.length) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setPaged((p) => ({ key, n: (p.key === key ? p.n : STEP) + STEP })));
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [key, shown, list.length]);

  const count = saved ? saved.ids.length + saved.custom.length : 0;
  const live = !!states; // the Now column only once the feed service has given a fresh reading

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-5 max-sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {POPULAR.length} status pages ready to add, or paste your own.{" "}
          {saved && (
            <>
              <span className="font-mono text-foreground tabular-nums">{count}</span> on{" "}
              <Link href="/" className="text-foreground underline-offset-4 hover:underline">
                your wall
              </Link>
            </>
          )}
        </p>
        <FeedDialog onAdd={addFeed} />
      </div>

      <div className="flex gap-2 max-sm:flex-col">
        <InputGroup className="sm:max-w-sm">
          <InputGroupAddon>
            <SearchIcon strokeWidth={1.5} />
          </InputGroupAddon>
          <InputGroupInput ref={search} type="search" aria-label="Search vendors" placeholder={`Search ${POPULAR.length} vendors`} value={q} onChange={(e) => setQ(e.target.value)} />
          <InputGroupAddon align="inline-end" className="max-sm:hidden">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <Select items={SHOW} value={category} onValueChange={(v) => setCategory(v ?? "all")}>
          <SelectTrigger aria-label="Category" className="sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="all">All categories</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                <span className="flex w-full justify-between gap-4">
                  {c.label} <span className="font-mono text-xs text-muted-foreground tabular-nums">{c.n}</span>
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Vendor</TableHead>
              <TableHead className="w-40 max-md:hidden">Category</TableHead>
              {live && <TableHead className="w-36 max-sm:hidden">Now</TableHead>}
              <TableHead className="w-36 pr-4 text-right max-sm:w-28">
                <span className="sr-only">On the wall</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.slice(0, shown).map((p, i) => (
              <Row key={p.id} rowRef={i === shown - LEAD && list.length > shown ? more : undefined} source={p} on={!!saved && onWall(saved, p.id)} ready={!!saved} live={live} state={states?.[p.id]} onChange={(on) => change((s) => withVendor(s, p.id, on))} />
            ))}
          </TableBody>
        </Table>
        {/* Outside the table: a cell spanning columns that a narrow screen hides would add empty ones back. */}
        {list.length > shown && (
          <p ref={end} className="border-t py-3 text-center text-sm text-muted-foreground">
            Showing {shown} of {list.length}
          </p>
        )}
        {list.length === 0 && (
          <div className="border-t py-10 text-center">
            <p className="font-medium">No vendor matches “{needle.trim()}”</p>
            <p className="mt-1 text-sm text-muted-foreground">If it has a status page with a feed, paste the feed below</p>
          </div>
        )}
      </div>

      <CustomFeed onAdd={addFeed} />
    </div>
  );
}

function Row({ rowRef, source: p, on, ready, live, state, onChange }: { rowRef?: React.Ref<HTMLTableRowElement>; source: Source; on: boolean; ready: boolean; live: boolean; state?: State; onChange: (on: boolean) => void }) {
  const custom = p.category === "Custom";
  return (
    <TableRow ref={rowRef}>
      <TableCell className="pl-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo source={p} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {/* On a phone the Now column is left out; its dot sits by the name instead. */}
              {state && (
                <span className="contents sm:hidden">
                  <Signal state={state} />
                  <span className="sr-only">{LABEL[state]}</span>
                </span>
              )}
              <span className="truncate font-medium">{p.name}</span>
              {on && (
                <Badge variant="outline" className="shrink-0">
                  <CheckIcon strokeWidth={2} /> On the wall
                </Badge>
              )}
            </div>
            <span className="block truncate font-mono text-xs text-muted-foreground">{custom ? p.url : siteOf(p)}</span>
          </div>
        </div>
      </TableCell>
      <TableCell className="truncate text-secondary-foreground max-md:hidden">{custom ? "Your own feed" : p.category}</TableCell>
      {live && (
        <TableCell className="max-sm:hidden">
          {state ? (
            <span className="flex items-center gap-2">
              <Signal state={state} /> {LABEL[state]}
            </span>
          ) : (
            // Only what the feed service read just now. A vendor it could not read, or a pasted feed, says so.
            <span className="text-muted-foreground">{custom ? "" : "Not read"}</span>
          )}
        </TableCell>
      )}
      <TableCell className="pr-4 text-right">
        {ready &&
          (on ? (
            <Button variant="ghost" size="sm" onClick={() => onChange(false)} aria-label={`Remove ${p.name} from the wall`}>
              Remove
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => onChange(true)} aria-label={`Add ${p.name} to the wall`}>
              Add to wall
            </Button>
          ))}
      </TableCell>
    </TableRow>
  );
}

// The pasted-feed form, at the foot of the list and in the header's dialog. `stacked`: one field per line.
function FeedForm({ onAdd, onDone, stacked }: { onAdd: (s: Source) => void; onDone?: () => void; stacked?: boolean }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [checking, setChecking] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      const s = await checkFeed(url, name);
      onAdd(s);
      toastManager.add({ title: `${s.name} added to the wall`, type: "success" });
      setUrl("");
      setName("");
      onDone?.();
    } catch (err) {
      toastManager.add({ title: "Couldn’t add that feed", description: err instanceof Error ? err.message : String(err), type: "error" });
    } finally {
      setChecking(false);
    }
  }
  return (
    <form onSubmit={submit} className={cn("flex flex-1 gap-2", stacked ? "flex-col" : "max-sm:flex-col")}>
      <Input type="url" required autoFocus={stacked} aria-label="Feed URL" placeholder="Feed URL, often ending in /history.atom or /history.rss" value={url} onChange={(e) => setUrl(e.target.value)} className="flex-[2]" />
      <Input aria-label="Name (optional)" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} className="flex-1" />
      <Button type="submit" variant={stacked ? "default" : "outline"} disabled={checking}>
        {checking ? "Checking feed…" : "Check and add"}
      </Button>
    </form>
  );
}

function FeedDialog({ onAdd }: { onAdd: (s: Source) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <RssIcon strokeWidth={1.5} /> Paste a custom feed
      </DialogTrigger>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Paste a custom feed</DialogTitle>
          <DialogDescription>The RSS or Atom feed of any status page. It is read once to check it, then goes on your wall</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <FeedForm onAdd={onAdd} onDone={() => setOpen(false)} stacked />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function CustomFeed({ onAdd }: { onAdd: (s: Source) => void }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border p-4 max-lg:flex-col max-lg:items-stretch">
      <div className="flex shrink-0 items-center gap-3">
        <RssIcon className="size-5 text-muted-foreground" strokeWidth={1.5} />
        <div>
          <p className="text-sm font-medium">Not in the catalog?</p>
          <p className="text-sm text-muted-foreground">Paste the RSS or Atom feed of any status page</p>
        </div>
      </div>
      <FeedForm onAdd={onAdd} />
    </div>
  );
}
