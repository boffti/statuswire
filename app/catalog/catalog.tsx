"use client";

// The whole catalogue as a grid of cards, to search and add from: every vendor with its logo, category and (with a feed
// service) what its page says now, which walls it is on, and a box for pasting any feed. With one wall a press adds to it;
// with several the button lists them to pick from. Changes go through lib/wall-store.ts only.
// Reads: the bundled catalogue, the person's walls, and with NEXT_PUBLIC_FEEDS_URL set the feed service's current.json
// and logos (the same files the wall reads). Stores: the walls, through lib/walls.ts. Sends: a pasted feed address is read
// to check it. A Viewer of an organization can look, and is told once why there is nothing to press.
import { CheckIcon, ChevronDownIcon, PlusIcon, RssIcon, SearchIcon, XIcon } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import { LABEL, Logo, Signal } from "@/components/wall";
import { POPULAR, type Source } from "@/lib/feeds";
import { LIVE, loadSeeds } from "@/lib/live";
import { T } from "@/lib/accounts-text";
import { currentState, type State } from "@/lib/parse";
import { cn } from "@/lib/utils";
import { changeWall, checkFeed, customOf, findVendors, onWall, putBack, siteOf, titleOf, withSource } from "@/lib/wall-store";
import { contents, find, load, onWalls, useCanEdit, useScoped, useWallsOrganization, type Saved, type Wall, wallsSnapshot } from "@/lib/walls";

// Only in a build with Accounts mode (fixed at build time), so any other leaves out these words.
const viewer = process.env.NEXT_PUBLIC_MODE === "accounts" ? T.walls.viewer : null;

const CATEGORIES = Object.entries(Object.groupBy(POPULAR, (p) => p.category))
  .map(([c, l]) => ({ value: c, label: c, n: l!.length }))
  .sort((a, b) => a.label.localeCompare(b.label));
const NO_WALLS: Wall[] = [];
const countOf = (w: Wall) => w.ids.length + w.custom.length;
// Cards arrive a page at a time as the list scrolls. 24 fills whole rows at 3, 2 and 1 columns.
const PAGE = 24;

export function Catalog() {
  // The walls, read again when they change here, in another tab or on another computer. null until they are known; "" in a
  // browser that blocks saved data, where nothing can be added.
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => null);
  const state = useMemo(() => (raw ? load(null, raw, () => "").state : null), [raw]);
  const walls = state?.walls ?? NO_WALLS;
  const several = walls.length > 1;
  const org = useWallsOrganization();
  const mayEdit = useCanEdit();
  const [q, setQ] = useState("");
  const [picked, setCategory] = useState("all"); // "all", a category, or "wall:" and a wall's id
  const only = walls.find((w) => `wall:${w.id}` === picked); // one wall: only what is on it now, your own feeds included
  const byWall = !!only;
  const category = picked.startsWith("wall:") && !only ? "all" : picked; // that wall was deleted in another tab
  const [held, setHeld, at, still] = useScoped<Source | null>(null); // its list of walls is open: its card stays, whatever is unticked
  const [states, setStates] = useState<Record<string, State> | null>(null); // null: no reading (no feed service, or not yet)
  const search = useRef<HTMLInputElement>(null);

  // False: that wall is gone, deleted in another tab. Taking one off can be undone: a pasted feed's address, or the parts
  // chosen, may be kept nowhere else.
  const put = (p: Source, wall: string, on: boolean) => {
    const change = (f: (s: Saved) => Saved) => (still() ? changeWall(wall, f) : null); // else they are somebody else's by now
    const w = walls.find((x) => x.id === wall);
    const after = change((s) => withSource(s, p, on));
    if (!on && w) {
      const was = contents(w);
      toastManager.add({ title: `${p.name} removed from ${several ? titleOf(w) : "your wall"}`, actionProps: { children: "Undo", onClick: () => void change((s) => putBack(s, p, was)) } });
    }
    return !!after && !!find(after, wall);
  };
  const feedTo = { walls, current: state?.current ?? "", onAdd: (p: Source, wall: string) => put(p, wall, true) };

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
  const list = useMemo(() => {
    const mine = customOf(walls);
    if (held?.category === "Custom" && !mine.some((c) => c.id === held.id)) mine.push(held);
    return findVendors([...mine, ...POPULAR], needle, only ? "all" : category).filter((p) => !only || onWall(only, p.id) || p.id === held?.id);
  }, [walls, needle, category, only, held]);
  const onLabel = (w: Wall) => (several ? `On ${titleOf(w)}` : "On your wall");
  const show = [{ value: "all", label: "All categories" }, ...walls.map((w) => ({ value: `wall:${w.id}`, label: onLabel(w) })), ...CATEGORIES.map((c) => ({ value: c.value, label: c.label }))];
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

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-8 max-sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pt-5">
        <p className="text-sm text-muted-foreground">
          {viewer && org && !mayEdit ? viewer(org) : `${POPULAR.length} status pages ready to add, or paste your own.`}{" "}
          {raw === "" && <span className="text-foreground">This browser blocks saved data, so nothing can be added to a wall.</span>}
          {walls.length === 1 && (
            <button type="button" onClick={() => setCategory(`wall:${walls[0].id}`)} className="text-foreground underline-offset-4 hover:underline">
              <span className="font-mono tabular-nums">{countOf(walls[0])}</span> on your wall
            </button>
          )}
        </p>
        {mayEdit && <FeedDialog key={at} {...feedTo} />}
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
        <Select items={show} value={category} onValueChange={(v) => setCategory(v ?? "all")}>
          <SelectTrigger aria-label="Category" className="w-56 shrink-0 max-sm:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="all">All categories</SelectItem>
            {walls.map((w) => (
              <SelectItem key={w.id} value={`wall:${w.id}`}>
                <span className="flex w-full justify-between gap-4">
                  <span className="max-w-48 truncate">{onLabel(w)}</span> <span className="font-mono text-xs text-muted-foreground tabular-nums">{countOf(w)}</span>
                </span>
              </SelectItem>
            ))}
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
            {only && !needle.trim() ? `Nothing on ${several ? titleOf(only) : "your wall"} yet` : <>No vendor matches “{needle.trim()}”{only ? ` on ${several ? titleOf(only) : "your wall"}` : category !== "all" && !byWall && ` in ${category}`}</>}
          </p>
          {category !== "all" && (
            <Button variant="ghost" size="sm" className="mt-3" onClick={() => setCategory("all")}>
              {byWall ? "Browse all categories" : "Search all categories"}
            </Button>
          )}
          {/* Where a search comes up empty is where a pasted feed is wanted, so the form is right here. */}
          {mayEdit && (
            <div className="mx-auto mt-6 max-w-3xl px-4 text-left">
              <CustomFeed key={at} {...feedTo} />
            </div>
          )}
        </div>
      ) : (
        // Boxed cells on hairlines, like the wall's chips: each cell draws its right and bottom edge, so a short last row
        // ends cleanly instead of showing the seam colour where cells are missing.
        <ul role="list" className="grid grid-cols-1 border-t border-l sm:grid-cols-2 lg:grid-cols-3" aria-label="Vendors">
          {list.slice(0, shown).map((p) => (
            <li key={p.id} className="flex scroll-mt-24 border-r border-b">
              <VendorCard key={at} source={p} walls={walls} live={!!states} state={states?.[p.id]} onPut={mayEdit ? (wall, on) => put(p, wall, on) : undefined} onList={(open) => setHeld(() => (open ? p : null))} />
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

function VendorCard({ source: p, walls, live, state, onPut, onList }: { source: Source; walls: Wall[]; live: boolean; state?: State; onPut?: (wall: string, on: boolean) => void; onList: (open: boolean) => void }) {
  const custom = p.category === "Custom";
  const has = walls.filter((w) => onWall(w, p.id));
  const on = has.length > 0;
  return (
    // On a wall: the cell is raised to the card tone and carries a rule down its left edge, as a lit row does on Activity.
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
        {/* Several walls: a list of them, ticked where it is. It stays open, so one visit can put it on more than one.
            One wall: a toggle that says "On wall" while it is, and offers to take it off on hover or focus. */}
        {!onPut ? (
          on && <span className="truncate text-xs text-muted-foreground">On {has.map(titleOf).join(", ")}</span>
        ) : walls.length > 1 ? (
          <Menu onOpenChange={onList}>
            <MenuTrigger render={<Button variant={on ? "secondary" : "outline"} size="sm" className="min-w-0" />} aria-label={on ? `${p.name} is on ${has.map(titleOf).join(", ")}. Choose walls` : `Add ${p.name} to a wall`}>
              {on ? <CheckIcon strokeWidth={2} /> : <PlusIcon strokeWidth={1.5} />}
              <span className="max-w-36 truncate">{!on ? "Add to wall" : has.length === 1 ? `On ${titleOf(has[0])}` : `On ${has.length} walls`}</span>
              <ChevronDownIcon strokeWidth={1.5} className="opacity-60" />
            </MenuTrigger>
            <MenuPopup align="end" className="max-w-72 min-w-52">
              <MenuGroup>
                <MenuGroupLabel>Show {p.name} on</MenuGroupLabel>
                {walls.map((w) => (
                  <MenuCheckboxItem key={w.id} checked={onWall(w, p.id)} onCheckedChange={(next: boolean) => onPut(w.id, next)}>
                    <span className="block truncate">{titleOf(w)}</span>
                  </MenuCheckboxItem>
                ))}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        ) : (
          walls.length === 1 &&
          (on ? (
            <Button variant="secondary" size="sm" aria-pressed onClick={() => onPut(walls[0].id, false)} aria-label={`${p.name} is on your wall. Remove it`} className="group/on">
              <CheckIcon strokeWidth={2} className="group-hover/on:hidden group-focus-visible/on:hidden" />
              <XIcon strokeWidth={1.5} className="hidden group-hover/on:block group-focus-visible/on:block" />
              <span className="group-hover/on:hidden group-focus-visible/on:hidden">On wall</span>
              <span className="hidden group-hover/on:inline group-focus-visible/on:inline">Remove</span>
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => onPut(walls[0].id, true)} aria-label={`Add ${p.name} to your wall`}>
              <PlusIcon strokeWidth={1.5} /> Add to wall
            </Button>
          ))
        )}
      </div>
    </div>
  );
}

// The pasted-feed form, where a search finds nothing and in the header's dialog. `stacked`: one field per line.
// With several walls it asks which one, starting from the active wall.
type FeedTo = { walls: Wall[]; current: string; onAdd: (s: Source, wall: string) => boolean };
function FeedForm({ walls, current, onAdd, onDone, stacked }: FeedTo & { onDone?: () => void; stacked?: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const to = walls.find((w) => w.id === picked) ?? walls.find((w) => w.id === current);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [checking, setChecking] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!to) return;
    setChecking(true);
    try {
      const s = await checkFeed(url, name);
      if (!onAdd(s, to.id)) throw new Error("That wall was deleted. Pick another one");
      toastManager.add({ title: `${s.name} added to ${walls.length > 1 ? titleOf(to) : "the wall"}`, type: "success" });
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
      {to && walls.length > 1 && (
        <Select items={walls.map((w) => ({ value: w.id, label: titleOf(w) }))} value={to.id} onValueChange={setPicked}>
          <SelectTrigger aria-label="Wall" className={stacked ? undefined : "flex-1"}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {walls.map((w) => (
              <SelectItem key={w.id} value={w.id}>
                {titleOf(w)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
      <Button type="submit" variant={stacked ? "default" : "outline"} disabled={checking || !to}>
        {checking ? "Checking feed…" : "Check and add"}
      </Button>
    </form>
  );
}

function FeedDialog(to: FeedTo) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <RssIcon strokeWidth={1.5} /> Paste a custom feed
      </DialogTrigger>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Paste a custom feed</DialogTitle>
          <DialogDescription>The RSS or Atom feed of any status page. It is read once to check it, then goes on {to.walls.length > 1 ? "the wall you pick" : "your wall"}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <FeedForm {...to} onDone={() => setOpen(false)} stacked />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

// The pasted-feed form where a search finds nothing. The header's "Paste a custom feed" opens the same form anywhere.
function CustomFeed(to: FeedTo) {
  return (
    // Choosing a wall needs the form's full width, so then it goes under the words.
    <div className={cn("flex gap-4 border bg-background p-4 max-lg:flex-col", to.walls.length > 1 ? "flex-col" : "lg:items-center")}>
      <div className="flex shrink-0 items-center gap-3">
        <RssIcon className="size-5 text-muted-foreground" strokeWidth={1.5} />
        <div>
          <p className="text-sm font-medium">Not in the catalog?</p>
          <p className="text-sm text-muted-foreground">Paste the RSS or Atom feed of any status page</p>
        </div>
      </div>
      <FeedForm {...to} />
    </div>
  );
}
