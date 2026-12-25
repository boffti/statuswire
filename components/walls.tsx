"use client";

// The walls list (app/walls) and one wall's settings (app/walls/settings). Both read and write the person's walls
// through lib/walls.ts only: this browser's own, or those of the organization that is open, which a Viewer cannot change.
// The list reads each vendor's state the way the wall does.
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, EllipsisIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppShell } from "@/components/app-shell";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { Logo, Signal } from "@/components/wall";
import { T } from "@/lib/accounts-text";
import { feedReader } from "@/lib/adapters";
import { type Health, loadHealth, pinFeed } from "@/lib/health";
import { POPULAR, type Source } from "@/lib/feeds";
import { LIVE, loadSeeds } from "@/lib/live";
import NUMBERS from "@/lib/numbers.json";
import { type Feed, loadFeed, type State } from "@/lib/parse";
import { phoneSummary } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { inOrder, moved, wallState } from "@/lib/wall";
import { encodeWall, printsOf, shareLinks } from "@/lib/wall-link";
import { withVendor } from "@/lib/wall-store";
import { change, contents, create, duplicate, find, load, newId, onWalls, open, remove, rename, update, useCanEdit, useScoped, useWallsOrganization, wallsSnapshot, type Saved, type Wall, type Walls } from "@/lib/walls";

// Only in a build with Accounts mode (fixed at build time): any other leaves out these words, and the part that copies.
const W = process.env.NEXT_PUBLIC_MODE === "accounts" ? T.walls : null;
const CopyLater = process.env.NEXT_PUBLIC_MODE === "accounts" ? lazy(() => import("@/components/account-walls").then((m) => ({ default: m.CopyLater }))) : null;

const NUMBER = NUMBERS as Record<string, number>;
const named = (w: Wall) => w.name.trim() || "Untitled wall";
// A wall's services as the wall shows them: catalogue services, then pasted feeds, in the person's own order.
const sourcesOf = (w: Saved) => inOrder([...POPULAR.filter((p) => w.ids.includes(p.id)), ...w.custom], w.order);

const act = (f: (s: Walls) => Walls) => void change(f);
// The walls, kept up to date when they change here, in another tab or on another computer. null until they are known.
function useWalls() {
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => null);
  const state = useMemo(() => (raw ? load(null, raw, newId).state : null), [raw]);
  return [state, act] as const;
}
// Something in the page's address, read in the browser: the page itself is one static file.
const still = () => () => {};
const useAddress = <T,>(read: () => T) => useSyncExternalStore(still, read, () => null);

// Make a wall current and show it.
function useOpen() {
  const router = useRouter();
  return (id: string) => {
    act((s) => open(s, id));
    router.push("/");
  };
}

// ---------- an empty wall ----------

// A wall with nothing on it. own: the person's wall, with the way to the catalog to fill it. tv: the same wall in wall mode,
// where there is nothing to click, so it says how to leave. link: a view link holding no service this copy knows.
export function WallEmpty({ mode }: { mode: "own" | "tv" | "link" }) {
  const mayEdit = useCanEdit(mode !== "link");
  return (
    <Empty className="h-full min-h-80">
      <EmptyHeader>
        <EmptyMedia>
          <EmptyWallArt />
        </EmptyMedia>
        <EmptyTitle className="text-base font-medium">{mode === "link" ? "No services this version knows" : "This wall has no services yet"}</EmptyTitle>
        <EmptyDescription>
          {mode === "link"
            ? "This link holds none of the services in this copy’s catalog."
            : mode === "tv"
              ? "Leave wall mode to add some: press W, or point at the top right corner for the button. On a touch screen, touch with two fingers to show it."
              : W && !mayEdit ? W.emptyViewer : "Pick vendors from the catalog, or paste any status page’s RSS or Atom feed."}
        </EmptyDescription>
      </EmptyHeader>
      {mode === "own" && mayEdit && (
        <EmptyContent className="flex-row flex-wrap justify-center gap-2">
          <Button size="sm" render={<Link href="/catalog" />}>
            Browse the catalog
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

// Six wall tiles, five still empty and one lit green: line work in the theme's neutrals, status green the only colour,
// so it follows light and dark through the CSS variables. Drawn here: no image file, no request.
function EmptyWallArt() {
  const tiles = [0, 1, 2].flatMap((c) => [0, 1].map((r) => ({ x: 6 + c * 54, y: 9 + r * 46, first: c === 0 && r === 0, plus: c === 1 && r === 1 })));
  return (
    <svg viewBox="0 0 168 104" width="168" height="104" fill="none" aria-hidden="true">
      {tiles.map((t) =>
        t.first ? (
          <g key={`${t.x}${t.y}`}>
            <rect x={t.x + 0.5} y={t.y + 0.5} width="47" height="39" rx="6" className="fill-card stroke-border" />
            <circle cx={t.x + 11} cy={t.y + 12} r="3" className="fill-sig-ok" />
            <rect x={t.x + 8} y={t.y + 23} width="26" height="3" rx="1.5" className="fill-muted-foreground/40" />
            <rect x={t.x + 8} y={t.y + 30} width="16" height="3" rx="1.5" className="fill-muted-foreground/20" />
          </g>
        ) : (
          <g key={`${t.x}${t.y}`}>
            <rect x={t.x + 0.5} y={t.y + 0.5} width="47" height="39" rx="6" strokeDasharray="3 3" className="stroke-muted-foreground/30" />
            {t.plus && <path d={`M${t.x + 24} ${t.y + 14}v12M${t.x + 18} ${t.y + 20}h12`} strokeLinecap="round" strokeWidth="1.5" className="stroke-muted-foreground/50" />}
          </g>
        ),
      )}
    </svg>
  );
}

// ---------- the list ----------

// Every vendor on any wall, read once: the feed service's snapshot where the copy has one, the vendor's own feed for the
// rest, as the wall paints first. null: could not be read. `now`: when the last one came in, read then and not while
// rendering, so the server build can prerender the page. For a service some wall chose parts of, its component summary
// too (loadHealth, as the wall reads it), so each card leaves out what its wall leaves out (pinFeed, as the wall does).
// ponytail: one request per vendor on every visit when there is no feed service, plus, per service with chosen parts,
// two more (its summary.json and incidents.json). Cache them across visits if the walls page is ever opened often.
function useFeeds(walls: Wall[] | undefined) {
  const [got, setGot] = useState<{ f: Record<string, Feed | null>; h: Record<string, Health | null>; now: number }>({ f: {}, h: {}, now: 0 });
  const add = (f: Record<string, Feed | null>, h: Record<string, Health | null> = {}) => {
    const now = Date.now();
    setGot((x) => ({ f: { ...x.f, ...f }, h: { ...x.h, ...h }, now }));
  };
  const all = useMemo(() => [...new Map((walls ?? []).flatMap(sourcesOf).map((s) => [s.id, s])).values()], [walls]);
  const pinned = useMemo(() => new Set((walls ?? []).flatMap((w) => Object.entries(w.pins ?? {}).flatMap(([id, p]) => (p.length ? [id] : [])))), [walls]);
  const key = all.map((s) => s.id).sort().join(" ");
  useEffect(() => {
    if (!all.length) return;
    let live = true;
    void (async () => {
      const seeds = (await loadSeeds()).feeds;
      if (!live) return;
      add(Object.fromEntries(all.filter((s) => seeds[s.id]).map((s) => [s.id, seeds[s.id]])));
      await Promise.all(
        all
          .filter((s) => !seeds[s.id])
          .map(async (s) => {
            const feed = await loadFeed(s.url, s.relay, feedReader(s.via, s.page)).catch(() => null);
            if (live) add({ [s.id]: feed });
          }),
      );
    })();
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the list of vendors
  }, [key]);
  // Summaries on their own, so choosing parts on a wall reads the one new summary and not every feed again.
  const asked = useRef(new Set<string>());
  const pinnedKey = all.filter((s) => pinned.has(s.id)).map((s) => s.id).sort().join(" ");
  useEffect(() => {
    for (const s of all.filter((x) => pinned.has(x.id) && !asked.current.has(x.id))) {
      asked.current.add(s.id);
      void loadHealth(s.url, s.health ? s.page : undefined).then(
        (h) => add({}, { [s.id]: h }),
        () => add({}, { [s.id]: null }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pinnedKey` is the list of services with chosen parts
  }, [pinnedKey]);
  return got;
}

type Cell = State | "unread" | "waiting";
// A service with chosen parts waits for its summary, so the card never shows, even briefly, an incident the wall hides.
function cellOf(feed: Feed | null | undefined, health: Health | null | undefined, pins: string[] | undefined, now: number): Cell {
  if (feed === undefined || (pins?.length && health === undefined)) return "waiting";
  if (!feed) return "unread";
  const s = wallState(pinFeed(feed, health, pins).items, now);
  return s === "long" ? "ok" : s; // a long-running incident is not counted as open on the wall either
}

export function WallsList() {
  const [state] = useWalls();
  const org = useWallsOrganization();
  const mayEdit = useCanEdit();
  const { f: feeds, h: health, now } = useFeeds(state?.walls);
  const show = useOpen();
  const [q, setQ] = useState("");
  // A dialog keeps what it is about while it closes, so its words do not change during the closing animation.
  // `n` gives each opening a fresh name field.
  const [naming, setNaming] = useScoped<{ n: number; open: boolean; wall?: Wall }>({ n: 0, open: false });
  const [deleting, setDeleting] = useScoped<{ open: boolean; wall?: Wall }>({ open: false });
  const list = state?.walls.filter((w) => named(w).toLowerCase().includes(q.trim().toLowerCase())) ?? [];

  return (
    <AppShell
      here="walls"
      title={
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="text-[15px] font-medium">Walls</h1>
          {state && <span className="truncate text-sm text-muted-foreground max-sm:hidden">{W && org ? W.count(state.walls.length, org) : `${state.walls.length} ${state.walls.length === 1 ? "wall" : "walls"} in this browser`}</span>}
        </div>
      }
      actions={
        <>
          {state && state.walls.length > 3 && (
            <InputGroup className="w-56 max-sm:hidden">
              <InputGroupInput size="sm" type="search" placeholder="Find a wall" aria-label="Find a wall" value={q} onChange={(e) => setQ(e.target.value)} />
              <InputGroupAddon>
                <SearchIcon strokeWidth={1.5} />
              </InputGroupAddon>
            </InputGroup>
          )}
          {state && mayEdit && (
            <Button size="sm" onClick={() => setNaming((x) => ({ n: x.n + 1, open: true }))}>
              <PlusIcon strokeWidth={1.5} /> New wall
            </Button>
          )}
        </>
      }
    >
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 p-5 max-sm:grid-cols-1 max-sm:p-4 lg:overflow-y-auto">
        {W && org && !mayEdit && <p className="col-span-full text-sm text-muted-foreground">{W.viewer(org)}</p>}
        {CopyLater && org && (
          <Suspense fallback={null}>
            <CopyLater />
          </Suspense>
        )}
        {!state
          ? [0, 1].map((i) => <Skeleton key={i} className="h-64 rounded-2xl" />)
          : list.map((w) => (
              <WallCard
                key={w.id}
                wall={w}
                current={w.id === state.current}
                feeds={feeds}
                health={health}
                now={now}
                mayEdit={mayEdit}
                onOpen={() => show(w.id)}
                onRename={() => setNaming((x) => ({ n: x.n + 1, open: true, wall: w }))}
                onDuplicate={() => act((s) => duplicate(s, w.id, newId()))}
                onDelete={() => setDeleting(() => ({ open: true, wall: w }))}
              />
            ))}
        {state && !list.length && <p className="text-sm text-muted-foreground">No wall is called “{q.trim()}”</p>}
      </div>

      <NameDialog
        key={naming.n}
        open={naming.open}
        initial={naming.wall?.name ?? ""}
        title={naming.wall ? "Rename wall" : "New wall"}
        description={naming.wall ? undefined : "It starts empty. Add services to it from the catalog."}
        go={naming.wall ? "Rename" : "Create and open"}
        onClose={() => setNaming((x) => ({ ...x, open: false }))}
        onName={(name) => {
          if (naming.wall) act((s) => rename(s, naming.wall!.id, name));
          else {
            const id = newId();
            act((s) => create(s, name, id));
            show(id);
          }
          setNaming((x) => ({ ...x, open: false }));
        }}
      />

      <AlertDialog open={deleting.open} onOpenChange={(o) => !o && setDeleting((x) => ({ ...x, open: false }))}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting.wall && named(deleting.wall)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {W && org ? W.deleteWhat(org) : "Its services, pasted feeds, chosen parts and order go from this browser, and cannot be brought back. View links and embeds already copied keep working."}
              {state?.walls.length === 1 && " It is your only wall, so a new wall with the starter services takes its place."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" />}>Cancel</AlertDialogClose>
            <AlertDialogClose render={<Button variant="destructive" onClick={() => deleting.wall && act((s) => remove(s, deleting.wall!.id, newId()))} />}>Delete wall</AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </AppShell>
  );
}

const PREVIEW = 8; // cells in a card's small picture of its wall
const DOT: Record<Cell, string> = { ok: "bg-sig-ok", incident: "bg-sig-down", maintenance: "bg-sig-maint", unread: "bg-muted-foreground/50", waiting: "bg-muted-foreground/25" };

function WallCard({ wall, current, feeds, health, now, mayEdit, onOpen, onRename, onDuplicate, onDelete }: { wall: Wall; current: boolean; feeds: Record<string, Feed | null>; health: Record<string, Health | null>; now: number; mayEdit: boolean; onOpen: () => void; onRename: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const sources = sourcesOf(wall);
  const cells = sources.map((s) => ({ s, c: cellOf(feeds[s.id], health[s.id], wall.pins?.[s.id], now) }));
  const count = (c: Cell) => cells.filter((x) => x.c === c).length;
  const [down, maint, unread, waiting] = [count("incident"), count("maintenance"), count("unread"), count("waiting")];
  // Open incidents first in the picture, as on the wall.
  const shown = cells.toSorted((a, b) => Number(b.c === "incident") - Number(a.c === "incident"));
  const more = sources.length > PREVIEW ? sources.length - (PREVIEW - 1) : 0;
  const line = !sources.length ? "No services yet" : waiting ? "Checking" : phoneSummary({ total: sources.length, down, maint, unread });
  const dot: Cell = down ? "incident" : maint ? "maintenance" : unread ? "unread" : waiting ? "waiting" : "ok";

  return (
    // The active wall is the one "Wall" in the sidebar opens; opening another makes that one active.
    <Card aria-current={current || undefined} className={cn("overflow-hidden", current && "border-foreground ring-1 ring-foreground")}>
      <Button variant="ghost" onClick={onOpen} aria-label={`Open ${named(wall)}`} className="grid h-auto grid-cols-4 gap-px rounded-none border-0 border-b bg-border p-0 font-normal before:hidden hover:bg-border focus-visible:ring-inset focus-visible:ring-offset-0 sm:h-auto">
        {Array.from({ length: PREVIEW }, (_, i) => {
          const x = more && i === PREVIEW - 1 ? null : shown[i];
          return (
            <span key={i} className={cn("flex h-12 flex-col justify-center gap-1.5 bg-card px-3", x?.c === "incident" && "bg-sig-down/12")}>
              {x ? (
                <>
                  <span className={cn("size-1.5 rounded-full", DOT[x.c])} />
                  <span className="truncate text-left text-[11px] text-muted-foreground">{x.s.name}</span>
                </>
              ) : more && i === PREVIEW - 1 ? (
                <span className="font-mono text-xs text-muted-foreground tabular-nums">+{more}</span>
              ) : null}
            </span>
          );
        })}
      </Button>
      <div className="flex flex-col gap-2.5 p-4">
        <div className="flex items-center gap-2">
          <Button variant="link" onClick={onOpen} className="h-auto min-w-0 justify-start p-0 text-[15px] sm:h-auto sm:text-[15px]">
            <span className="truncate">{named(wall)}</span>
          </Button>
          {current && <Badge><CheckIcon strokeWidth={2} /> Active</Badge>}
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={`More for ${named(wall)}`} />}>
              <EllipsisIcon strokeWidth={1.5} />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={onOpen}>Open</MenuItem>
              <MenuItem render={<Link href={`/walls/settings?id=${encodeURIComponent(wall.id)}`} />}>Settings</MenuItem>
              {mayEdit && (
                <>
                  <MenuItem onClick={onRename}>Rename</MenuItem>
                  <MenuItem onClick={onDuplicate}>Duplicate</MenuItem>
                  <MenuSeparator />
                  <MenuItem variant="destructive" onClick={onDelete}>Delete</MenuItem>
                </>
              )}
            </MenuPopup>
          </Menu>
        </div>
        <p className="flex items-center gap-2 text-sm">
          {sources.length > 0 && (dot === "unread" || dot === "waiting" ? <span className={cn("size-2 shrink-0 rounded-full", DOT[dot])} /> : <Signal state={dot} live />)}
          <span className={cn(!sources.length && "text-muted-foreground")}>{line}</span>
        </p>
        <div>
          <Badge variant="outline">
            {sources.length} {sources.length === 1 ? "service" : "services"}
          </Badge>
        </div>
      </div>
    </Card>
  );
}

function NameDialog({ open, initial, title, description, go, onClose, onName }: { open: boolean; initial: string; title: string; description?: string; go: string; onClose: () => void; onName: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onName(name.trim());
          }}
          className="contents"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <DialogPanel>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Engineering" maxLength={60} />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
            <Button type="submit" disabled={!name.trim()}>
              {go}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

// ---------- one wall's settings ----------

// A badge for a README, drawn by the feed service, which has catalogue services only. The wall's detail and the
// settings page both copy it from here.
export const hasBadge = (source: Source) => !!LIVE && POPULAR.some((p) => p.id === source.id);
// Markdown for a README: the feed service's badge for this service, linking to its status page.
export async function copyBadge(source: Source) {
  const md = `[![${source.name} status](${LIVE}/v1/badge/${source.id}.svg)](${source.page || source.url})`;
  try {
    await navigator.clipboard.writeText(md);
    toastManager.add({ title: "Badge copied as Markdown", description: "It shows this service’s state from the feed service, read every few minutes, or every minute in an incident.", type: "success" });
  } catch {
    toastManager.add({ title: "The badge could not be copied", description: md, type: "error" });
  }
}

const SECTIONS = [
  ["general", "General"],
  ["vendors", "Services"],
  ["share", "Share"],
] as const;

export function WallSettings() {
  const [state] = useWalls();
  const org = useWallsOrganization();
  const mayEdit = useCanEdit();
  const show = useOpen();
  const id = useAddress(() => new URLSearchParams(location.search).get("id") ?? "");
  const origin = useAddress(() => location.origin) ?? "";
  const wall = state && id !== null ? find(state, id) : undefined;

  const crumbs = (
    <Breadcrumb className="min-w-0">
      <h1 className="sr-only">{wall ? `${named(wall)} settings` : "Wall settings"}</h1>
      <BreadcrumbList className="flex-nowrap text-[15px]">
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link href="/walls" />}>Walls</BreadcrumbLink>
        </BreadcrumbItem>
        {wall && (
          <>
            <BreadcrumbSeparator />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbLink render={<button type="button" onClick={() => show(wall.id)} />} className="truncate">
                {named(wall)}
              </BreadcrumbLink>
            </BreadcrumbItem>
          </>
        )}
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage className="font-medium">Settings</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );

  if (!state || id === null)
    return (
      <AppShell here="walls" title={crumbs}>
        <div className="space-y-4 p-8">
          <Skeleton className="h-10 w-80" />
          <Skeleton className="h-40 w-full max-w-3xl" />
        </div>
      </AppShell>
    );
  if (!wall)
    return (
      <AppShell here="walls" title={crumbs}>
        <Empty>
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">{W && org ? W.missingTitle(org) : "This wall is not in this browser"}</EmptyTitle>
            <EmptyDescription>{W && org ? W.missing : "Walls are kept in the browser they were made in. It may have been deleted, or made somewhere else."}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" render={<Link href="/walls" />}>
              Your walls
            </Button>
          </EmptyContent>
        </Empty>
      </AppShell>
    );

  const sources = sourcesOf(wall);
  const edit = (f: (s: Saved) => Saved) => act((s) => update(s, wall.id, f(contents(find(s, wall.id) ?? wall))));
  const step = (i: number, by: -1 | 1) => edit((x) => ({ ...x, order: moved(sources.map((s) => s.id), sources[i].id, sources[i + by].id) }));
  const drop = (s: Source) => edit((x) => withVendor(x, s.id, false));

  const ids = POPULAR.filter((p) => wall.ids.includes(p.id)).map((p) => NUMBER[p.id]);
  const links = shareLinks(encodeWall(ids, printsOf(wall.pins, NUMBER)), origin, "/");
  const left = wall.custom.length;
  const parts = wall.ids.some((id) => wall.pins?.[id]?.length);

  return (
    <AppShell here="walls" title={crumbs}>
      {/* On a desktop the frame is one screen tall (AppShell), so the settings scroll inside it. */}
      <div className="flex min-h-0 flex-1 gap-10 px-5 py-6 sm:px-8 lg:overflow-y-auto">
        <nav aria-label="Sections" className="sticky top-6 hidden w-40 shrink-0 flex-col gap-0.5 self-start md:flex">
          {SECTIONS.map(([to, label]) => (
            <Button key={to} variant="ghost" size="sm" className="justify-start font-normal text-secondary-foreground" render={<a href={`#${to}`} />}>
              {label}
            </Button>
          ))}
        </nav>

        <div className="min-w-0 max-w-3xl flex-1 space-y-12">
          {W && org && !mayEdit && <p className="text-sm text-muted-foreground">{W.viewer(org)}</p>}
          <Section id="general" title="General" hint={W && org ? W.nameHint(org) : "What this wall is called in this browser."}>
            <Field className="sm:grid sm:grid-cols-[200px_1fr] sm:items-center sm:gap-6">
              <FieldLabel>Name</FieldLabel>
              <Input value={wall.name} placeholder="Untitled wall" maxLength={60} readOnly={!mayEdit} onChange={(e) => act((s) => rename(s, wall.id, e.target.value))} className="max-w-sm" />
            </Field>
          </Section>

          <Section id="vendors" title="Services" hint={sources.length ? `${sources.length} on this wall, in the order the wall shows them.` : "None yet."}>
            {sources.length > 0 && (
              <ul className="divide-y rounded-xl border">
                {sources.map((s, i) => {
                  const pins = wall.pins?.[s.id]?.length ?? 0;
                  return (
                    <li key={s.id} className="flex items-center gap-3 py-2 pr-2 pl-3">
                      <Logo source={s} small />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <span className="font-medium">{s.name}</span>
                        <span className="ml-2 text-muted-foreground">{s.category === "Custom" ? "Pasted feed" : pins ? `${pins} ${pins === 1 ? "part" : "parts"} chosen` : s.category}</span>
                      </span>
                      {/* Not on a phone, where the row has no room for it; the service's detail on the wall has it there. */}
                      {hasBadge(s) && (
                        <Button variant="ghost" size="xs" className="text-muted-foreground max-sm:hidden" onClick={() => copyBadge(s)}>
                          Copy badge
                        </Button>
                      )}
                      {mayEdit && (
                        <>
                          <Button variant="ghost" size="icon-xs" aria-label={`Move ${s.name} earlier`} disabled={i === 0} onClick={() => step(i, -1)}>
                            <ArrowUpIcon strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="icon-xs" aria-label={`Move ${s.name} later`} disabled={i === sources.length - 1} onClick={() => step(i, 1)}>
                            <ArrowDownIcon strokeWidth={1.5} />
                          </Button>
                          <Button variant="ghost" size="icon-xs" aria-label={`Remove ${s.name}`} onClick={() => drop(s)}>
                            <XIcon strokeWidth={1.5} />
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {mayEdit && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <Button variant="outline" size="sm" render={<Link href="/catalog" />}>
                  Browse the catalog
                </Button>
                <span className="text-xs text-muted-foreground">Lists every vendor, takes any RSS or Atom feed, and adds each to the wall you pick. The parts of a service are chosen in its detail on the wall.</span>
              </div>
            )}
          </Section>

          <Section id="share" title="Share" hint={`Show this wall somewhere else, read-only. Each holds the wall's catalogue services and the parts chosen of them, and nothing else: no order or pasted feeds.${left ? ` Its ${left} pasted ${left === 1 ? "feed is" : "feeds are"} left out.` : ""}`}>
            <div className="space-y-6">
              <ShareRow label="View link" hint="Opens this wall read-only in any browser." value={links.view} what="View link" n={ids.length} left={left} parts={parts} />
              <ShareRow label="TV link" hint="The view link in wall mode: tiles only, scaled to the screen, which is kept awake." value={links.tv} what="TV link" n={ids.length} left={left} parts={parts} />
              <ShareRow label="Embed code" hint="Puts the wall inside another page, such as an internal dashboard or a wiki." value={links.embed} what="Embed code" n={ids.length} left={left} parts={parts} />
            </div>
          </Section>
        </div>
      </div>
    </AppShell>
  );
}

function Section({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-[15px] font-medium">
        {title}
      </h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

// Copies the same text, with the same message, as the wall's own menu.
function ShareRow({ label, hint, value, what, n, left, parts }: { label: string; hint: string; value: string; what: string; n: number; left: number; parts: boolean }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toastManager.add({
        title: `${what} copied, with ${n} ${n === 1 ? "service" : "services"}`,
        description: left ? `Your ${left} pasted ${left === 1 ? "feed is" : "feeds are"} not in the link.` : `Anyone who opens it sees these services, ${parts ? "with only the parts you chose, " : ""}read-only.`,
        type: "success",
      });
    } catch {
      toastManager.add({ title: "The link could not be copied", description: value, type: "error" });
    }
  };
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldDescription>{hint}</FieldDescription>
      <div className="flex w-full items-center gap-2">
        <Input readOnly value={value} aria-label={label} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button variant="outline" size="sm" onClick={copy} disabled={!value}>
          Copy
        </Button>
      </div>
    </Field>
  );
}
