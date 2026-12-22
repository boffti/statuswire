"use client";

// The whole catalogue as a grid of cards, to search and add from: every vendor with its logo, category and (with a feed
// service) what its page says now, whether it is on the wall, and a box for pasting any feed. Changes go through lib/wall-store.ts only.
// Reads: the bundled catalogue, this browser's wall, and with NEXT_PUBLIC_FEEDS_URL set the feed service's current.json
// and logos (the same files the wall reads). Stores: the wall, in this browser. Sends: a pasted feed address is read
// to check it, exactly as the wall's own picker does.
import { CheckIcon, PlusIcon, RssIcon, SearchIcon, XIcon } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import { LABEL, Logo, Signal } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { LIVE, loadSeeds } from "@/lib/live";
import { currentState, type State } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { checkFeed, findVendors, onWall, readWall, type Saved, siteOf, wallName, withCustom, withVendor, writeWall } from "@/lib/wall-store";
import { onWalls } from "@/lib/walls";

const CATEGORIES = Object.entries(Object.groupBy(POPULAR, (p) => p.category))
  .map(([c, l]) => ({ value: c, label: c, n: l!.length }))
  .sort((a, b) => a.label.localeCompare(b.label));
const SHOW = [
  { value: "all", label: `All categories` },
  { value: "wall", label: "On your wall" },
  ...CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
];
// Cards arrive a page at a time as the list scrolls. 24 fills whole rows at 3, 2 and 1 columns.
const PAGE = 24;

export function Catalog() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [name, setName] = useState<string | null>(null); // the wall being changed, named when there are several
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [states, setStates] = useState<Record<string, State> | null>(null); // null: no reading (no feed service, or not yet)
  const search = useRef<HTMLInputElement>(null);

  // The wall as stored, and again when it changes: in another tab, or the header's wall menu switching walls here.
  useEffect(() => {
    const load = () => {
      setSaved(readWall());
      setName(wallName());
    };
    load();
    return onWalls(load);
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

  // Typing stays quick however long the list: the filtering waits behind the keystroke.
  const needle = useDeferredValue(q);
  // "wall": only what is on the wall now, your own feeds included.
  const list = useMemo(
    () => findVendors([...(saved?.custom ?? []), ...POPULAR], needle, category === "wall" ? "all" : category).filter((p) => category !== "wall" || (!!saved && onWall(saved, p.id))),
    [saved, needle, category],
  );
  // A page of cards at a time, the next one loaded as the end of the list comes near: counted afresh for each search,
  // which starts at the top. Tabbing to the last card scrolls it into view, so the keyboard loads more the same way.
  const key = `${category}\n${needle}`;
  const [paged, setPaged] = useState({ key, n: PAGE });
  const shown = paged.key === key ? paged.n : PAGE;
  const end = useRef<HTMLDivElement>(null);
  const more = list.length > shown;
  useEffect(() => {
    if (!more || !end.current) return;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setPaged({ key, n: shown + PAGE }), { rootMargin: "0px 0px 600px" });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [key, shown, more]);

  const count = saved ? saved.ids.length + saved.custom.length : 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-8 max-sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pt-5">
        <p className="text-sm text-muted-foreground">
          {POPULAR.length} status pages ready to add, or paste your own.{" "}
          {saved && (
            <>
              <button type="button" onClick={() => setCategory("wall")} className="text-foreground underline-offset-4 hover:underline">
                <span className="font-mono tabular-nums">{count}</span> on {name ? <span className="font-medium">{name}</span> : "your wall"}
              </button>
            </>
          )}
        </p>
        <FeedDialog onAdd={addFeed} />
      </div>

      {/* Search stays in reach while the cards scroll beneath it. */}
      <div className="sticky top-0 z-10 -mx-5 mb-4 flex gap-2 border-b bg-background px-5 py-3 max-sm:-mx-4 max-sm:px-4">
        <InputGroup className="min-w-0 flex-1 sm:max-w-md">
          <InputGroupAddon>
            <SearchIcon strokeWidth={1.5} />
          </InputGroupAddon>
          <InputGroupInput ref={search} type="search" aria-label="Search vendors" placeholder={`Search ${POPULAR.length} vendors`} value={q} onChange={(e) => setQ(e.target.value)} />
          <InputGroupAddon align="inline-end" className="max-sm:hidden">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <Select items={SHOW} value={category} onValueChange={(v) => setCategory(v ?? "all")}>
          <SelectTrigger aria-label="Category" className="w-56 shrink-0 max-sm:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="all">All categories</SelectItem>
            <SelectItem value="wall">
              <span className="flex w-full justify-between gap-4">
                {name ? `On ${name}` : "On your wall"} <span className="font-mono text-xs text-muted-foreground tabular-nums">{count}</span>
              </span>
            </SelectItem>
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

      {list.length === 0 ? (
        <div className="border py-12 text-center">
          <p className="font-medium">
            {category === "wall" && !needle.trim() ? "Nothing on your wall yet" : <>No vendor matches “{needle.trim()}”{category !== "all" && ` in ${category === "wall" ? "your wall" : category}`}</>}
          </p>
          {category !== "all" && (
            <Button variant="ghost" size="sm" className="mt-3" onClick={() => setCategory("all")}>
              {category === "wall" ? "Browse all categories" : "Search all categories"}
            </Button>
          )}
          {/* Where a search comes up empty is where a pasted feed is wanted, so the form is right here. */}
          <div className="mx-auto mt-6 max-w-3xl px-4 text-left">
            <CustomFeed onAdd={addFeed} />
          </div>
        </div>
      ) : (
        // Boxed cells on hairlines, like the wall's chips: each cell draws its right and bottom edge, so a short last row
        // ends cleanly instead of showing the seam colour where cells are missing.
        <ul role="list" className="grid grid-cols-1 border-t border-l sm:grid-cols-2 lg:grid-cols-3" aria-label="Vendors">
          {list.slice(0, shown).map((p) => (
            <li key={p.id} className="flex scroll-mt-24 border-r border-b">
              <VendorCard source={p} on={!!saved && onWall(saved, p.id)} ready={!!saved} live={!!states} state={states?.[p.id]} onChange={(on) => change((s) => withVendor(s, p.id, on))} />
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && (
        <div ref={end} className="mt-4 flex justify-center">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            Showing <span className="font-mono tabular-nums">{Math.min(shown, list.length)}</span> of <span className="font-mono tabular-nums">{list.length}</span>
          </p>
        </div>
      )}
    </div>
  );
}

function VendorCard({ source: p, on, ready, live, state, onChange }: { source: Source; on: boolean; ready: boolean; live: boolean; state?: State; onChange: (on: boolean) => void }) {
  const custom = p.category === "Custom";
  return (
    // On the wall: the cell is raised to the card tone and carries a rule down its left edge, as a lit row does on Activity.
    <div className={cn("flex w-full flex-col gap-4 bg-background p-4 transition-colors duration-150 hover:bg-card", on && "bg-card shadow-[inset_2px_0_0_var(--foreground)]")}>
      <div className="flex min-w-0 items-start gap-3">
        {/* The picker's green check, on the logo's corner, so what is on the wall shows at a glance down the grid. */}
        <span className="relative shrink-0">
          <Logo source={p} sheet />
          {on && (
            <span className="absolute -right-1.5 -bottom-1.5 grid size-4 place-items-center rounded-full bg-sig-ok text-background ring-2 ring-card">
              <CheckIcon className="size-2.5" strokeWidth={3} />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium">{p.name}</h3>
          <p className="truncate font-mono text-xs text-muted-foreground">{custom ? p.url : siteOf(p)}</p>
        </div>
        {/* Only what the feed service read just now. A vendor it could not read says so; a pasted feed, nothing. */}
        {live && !custom && (
          <span className={cn("flex shrink-0 items-center gap-1.5 text-xs", state ? "text-secondary-foreground" : "text-muted-foreground")}>
            {state ? (
              <>
                <Signal state={state} /> {LABEL[state]}
              </>
            ) : (
              "Not read"
            )}
          </span>
        )}
      </div>
      <div className="mt-auto flex min-h-8 items-center justify-between gap-2">
        <span className="truncate text-xs text-muted-foreground">{custom ? "Your own feed" : p.category}</span>
        {/* One toggle: it says "On wall" while it is, and offers to take it off on hover or focus. */}
        {ready &&
          (on ? (
            <Button variant="secondary" size="sm" aria-pressed onClick={() => onChange(false)} aria-label={`${p.name} is on your wall. Remove it`} className="group/on">
              <CheckIcon strokeWidth={2} className="group-hover/on:hidden group-focus-visible/on:hidden" />
              <XIcon strokeWidth={1.5} className="hidden group-hover/on:block group-focus-visible/on:block" />
              <span className="group-hover/on:hidden group-focus-visible/on:hidden">On wall</span>
              <span className="hidden group-hover/on:inline group-focus-visible/on:inline">Remove</span>
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => onChange(true)} aria-label={`Add ${p.name} to your wall`}>
              <PlusIcon strokeWidth={1.5} /> Add to wall
            </Button>
          ))}
      </div>
    </div>
  );
}

// The pasted-feed form, where a search finds nothing and in the header's dialog. `stacked`: one field per line.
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

// The pasted-feed form where a search finds nothing. The header's "Paste a custom feed" opens the same form anywhere.
function CustomFeed({ onAdd }: { onAdd: (s: Source) => void }) {
  return (
    <div className="flex items-center gap-4 border bg-background p-4 max-lg:flex-col max-lg:items-stretch">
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
