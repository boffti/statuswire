"use client";

// The frame every screen sits in: the sidebar and the page beside it. The wall leaves it out in wall (TV) mode, in an
// embed, on a view link and in full screen (app/page.tsx), so those look exactly as they did before it existed.
// What it shows depends on MODE: no account parts when sign-in is off (the default); in Accounts mode
// the organization and the signed-in person. The account parts load only when MODE is not open, so an
// Open build has none of their code. With sign-up closed they show only in a browser that has used sign-in here
// (lib/account-hint.ts); everyone else sees the sidebar as it is with sign-in off, plus "Sign in" at its foot.
import { ActivityIcon, BellIcon, NetworkIcon, ChevronDownIcon, HeartPulseIcon, LayersIcon, LayoutGridIcon, LibraryIcon, SlidersHorizontalIcon } from "lucide-react";
import Link from "next/link";
import { lazy, Suspense, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "@/components/ui/preview-card";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Menu, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { wallName } from "@/lib/wall-store";
import { cn } from "@/lib/utils";
import { useAccountHint } from "@/lib/account-hint";
import { change, currentWall, load, onWalls, open as openWall, wallCount, wallsSnapshot } from "@/lib/walls";

// Pages that work on one wall: with several walls their header leads with its name, as the wall page's does.
const ON_WALL: Here[] = ["activity", "alerts"];

// Whether the sidebar is open or collapsed, as last chosen, so it stays that way from page to page. Each page mounts its
// own frame, so without this every page would start from its own default. Stored in this browser only (TRUST.md).
const SIDEBAR_KEY = "statuswire:sidebar";
const onSidebar = (f: () => void) => {
  addEventListener("storage", f);
  addEventListener(SIDEBAR_KEY, f);
  return () => {
    removeEventListener("storage", f);
    removeEventListener(SIDEBAR_KEY, f);
  };
};
const keepSidebar = (open: boolean) => {
  localStorage.setItem(SIDEBAR_KEY, open ? "open" : "collapsed");
  dispatchEvent(new Event(SIDEBAR_KEY));
};

const mode = process.env.NEXT_PUBLIC_MODE;
const accountsMode = mode === "accounts";
// Whether this browser shows the account parts. Open builds never do, and leave out the code that asks.
const useAccountParts = mode === "open" ? () => false : useAccountHint;
const Org = accountsMode ? lazy(() => import("@/components/shell-account").then((m) => ({ default: m.ShellOrg }))) : null;
// Keeps the organization's walls in step with the server, for as long as a page that shows them is open.
const AccountWalls = accountsMode ? lazy(() => import("@/components/account-walls").then((m) => ({ default: m.AccountWalls }))) : null;
const Person = mode === "open" ? null : lazy(() => import("@/components/shell-account").then((m) => ({ default: m.ShellPerson })));

export type Here = "wall" | "walls" | "catalog" | "activity" | "alerts" | "health" | "map" | "settings";

const main = [
  // The current wall; "Walls" (app/walls), their list, follows it (Nav).
  { here: "wall", href: "/", label: "Wall", icon: LayoutGridIcon },
  { here: "catalog", href: "/catalog", label: "Catalog", icon: LibraryIcon },
  { here: "activity", href: "/activity", label: "Activity", icon: ActivityIcon },
  { here: "alerts", href: "/alerts", label: "Alerts", icon: BellIcon },
  { here: "health", href: "/health", label: "Feed health", icon: HeartPulseIcon },
  { here: "map", href: "/map", label: "Map", icon: NetworkIcon },
] as const;
const settings = { here: "settings", href: "/settings", label: "Settings", icon: SlidersHorizontalIcon } as const;
// For someone signed in, their own settings. A full page load: a page-view counter loaded on this page is gone by then
// (components/analytics.ts).
const ownSettings = { ...settings, href: "/settings/profile", load: true };

// On a phone the sidebar is a menu over the page: close it on a choice, even one that stays on this page.
const useClose = () => {
  const { setOpenMobile } = useSidebar();
  return () => setOpenMobile(false);
};

// Collapsed to icons, an entry's name shows in a small card beside it on hover or keyboard focus. A card, not coss's
// tooltip: hover detail is always a styled card here.
// The card is always there and only kept shut while the sidebar is expanded (or a phone menu): swapping the entry in and
// out of it would rebuild the link and lose keyboard focus on Ctrl/Cmd+B.
export function Named({ label, children }: { label: string; children: ReactElement }) {
  const { state, isMobile } = useSidebar();
  const shown = state === "collapsed" && !isMobile;
  const [open, setOpen] = useState(false);
  if (open && !shown) setOpen(false); // a card left open when the sidebar expanded must not come back on the next collapse
  return (
    <PreviewCard open={shown && open} onOpenChange={setOpen}>
      <PreviewCardTrigger delay={150} closeDelay={0} render={children} />
      {shown && (
        <PreviewCardPopup side="right" sideOffset={10} className="w-auto px-2.5 py-1.5 text-xs font-medium">
          {label}
        </PreviewCardPopup>
      )}
    </PreviewCard>
  );
}

// load: a full page load instead of Next's own. count: a number beside the entry's name (a badge), or on its icon when
// the sidebar is collapsed to icons.
type Entry = { here: Here; href: string; label: string; icon: (typeof main)[number]["icon"]; count?: number; load?: boolean };
function Item({ item, here }: { item: Entry; here: Here }) {
  const Icon = item.icon;
  const A = item.load ? "a" : Link;
  const close = useClose();
  return (
    <SidebarMenuItem>
      <Named label={item.label}>
        <SidebarMenuButton isActive={item.here === here} onClick={close} className={item.count !== undefined ? "relative" : undefined} render={<A href={item.href} aria-current={item.here === here ? "page" : undefined} />}>
          <Icon strokeWidth={1.5} />
          <span>{item.label}</span>
          {item.count !== undefined && (
            <span aria-hidden className="absolute top-0 right-0 hidden min-w-3.5 rounded-full bg-sidebar-foreground px-0.5 text-center font-mono text-[9px] leading-3.5 font-medium tabular-nums text-sidebar group-data-[collapsible=icon]:block">
              {item.count}
            </span>
          )}
        </SidebarMenuButton>
      </Named>
      {item.count !== undefined && <SidebarMenuBadge className="font-mono">{item.count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}

// title: a page's name, shown in a header with the sidebar's button; a node (a breadcrumb) is shown as it is. actions sit
// at the header's other end. The wall leaves both out and puts that button in its own header instead. off: no sidebar
// (the wall in TV mode, an embed, a view link, full screen). The frame around the page stays the same either way, so
// turning the sidebar on or off never rebuilds the wall beneath it. others: a view link or an embed, which has nothing to do
// with this person's walls, so they are neither read nor asked for.
export function AppShell({ here, title, actions, off, others, children }: { here: Here; title?: ReactNode; actions?: ReactNode; off?: boolean; others?: boolean; children: ReactNode }) {
  // Until a choice is made: collapsed to icons on the wall, so its tiles keep their width; open on every other page (the
  // walls pages have a title). The page's first HTML can't know the choice, so it starts from that default.
  const kept = useSyncExternalStore(onSidebar, () => localStorage.getItem(SIDEBAR_KEY), () => null);
  const open = kept ? kept === "open" : here !== "wall" || !!title;
  const wall = useSyncExternalStore(onWalls, title ? wallName : () => null, () => null); // only the header says it
  return (
    <SidebarProvider open={open} onOpenChange={keepSidebar} className="lg:h-dvh">
      {!off && <Nav here={here} />}
      <SidebarInset render={title ? undefined : <div />} className="min-w-0">
        {title && (
          <header className="flex min-h-14 shrink-0 items-center gap-2 border-b px-5 py-2 max-sm:pl-4">
            <SidebarTrigger className="-ml-1.5 md:hidden" />
            {wall && ON_WALL.includes(here) && <WallSwitch />}
            {typeof title === "string" ? <h1 className={cn("text-[15px] font-medium", wall && ON_WALL.includes(here) && "text-muted-foreground")}>{title}</h1> : title}
            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
          </header>
        )}
        {children}
        {AccountWalls && !others && (
          <Suspense fallback={null}>
            <AccountWalls quiet={!!off} />
          </Suspense>
        )}
      </SidebarInset>
    </SidebarProvider>
  );
}

// The current wall's name in a page's header, with several walls: a menu to make another one current. The page reads
// the walls again on the change (each listens with onWalls); the wall page passes onSwitch to show the new one.
export function WallSwitch({ onSwitch }: { onSwitch?: () => void }) {
  const raw = useSyncExternalStore(onWalls, wallsSnapshot, () => "");
  if (!raw) return null;
  const all = load(null, raw, () => "").state;
  if (all.walls.length < 2) return null;
  const cur = currentWall(all);
  const named = (n: string) => n.trim() || "Untitled wall";
  return (
    <>
      <Menu>
        <MenuTrigger
          render={<button type="button" />}
          aria-label={`Wall: ${named(cur.name)}. Switch wall`}
          className="-mx-1.5 flex max-w-[40%] shrink-0 items-center gap-1 px-1.5 py-1 text-[15px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
        >
          <span className="truncate">{named(cur.name)}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
        </MenuTrigger>
        <MenuPopup align="start" className="min-w-52">
          <MenuRadioGroup
            value={cur.id}
            onValueChange={(id: string) => {
              change((s) => openWall(s, id));
              onSwitch?.();
            }}
          >
            {all.walls.map((w) => (
              <MenuRadioItem key={w.id} value={w.id} closeOnClick>
                <span className="truncate">{named(w.name)}</span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem render={<Link href="/walls" />}>Manage walls</MenuItem>
        </MenuPopup>
      </Menu>
      <span aria-hidden className="text-muted-foreground/60">/</span>
    </>
  );
}

function Nav({ here }: { here: Here }) {
  const close = useClose();
  const parts = useAccountParts();
  const bottom: Entry[] = [parts && mode !== "open" ? ownSettings : settings];
  // How many walls there are. The page's first HTML is the same for everyone, so it says one until it has loaded.
  const walls = useSyncExternalStore(onWalls, wallCount, () => 1);
  // "Wall" stays one click from anywhere and opens the current one; "Walls" below it lists them all, and is where another
  // is made, so it shows even with one. It says how many once there are two.
  const items = main.flatMap<Entry>((item) =>
    item.here !== "wall" ? [item] : [item, { here: "walls", href: "/walls", label: "Walls", icon: LayersIcon, count: walls > 1 ? walls : undefined }],
  );
  return (
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            {/* Open: the name with the toggle at the far end, without the mark: the mark is an S, and beside the name it
                reads as "S statuswire". Collapsed to icons: the name hides and the toggle takes its place. Phones keep the header's toggle, where the sidebar is a drawer. */}
            <SidebarMenuItem className="flex items-center gap-1">
              <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              {Org && parts ? (
                <Suspense fallback={null}>
                  <Org />
                </Suspense>
              ) : (
                <Named label="statuswire">
                  <SidebarMenuButton size="lg" onClick={close} data-brand aria-label="statuswire" render={<Link href="/" />}>
                    <span className="text-[17px] font-medium tracking-tight">statuswire</span>
                  </SidebarMenuButton>
                </Named>
              )}
              </div>
              <SidebarTrigger className="size-8 shrink-0 max-md:hidden" />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <nav aria-label="Main" className="contents">
        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu>
              {items.map((item) => (
                <Item key={item.here} item={item} here={here} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            {bottom.map((item) => (
              <Item key={item.here} item={item} here={here} />
            ))}
          </SidebarMenu>
          {Person ? (
            <Suspense fallback={null}>
              <Person />
            </Suspense>
          ) : (
            <p className="border-t px-2 pt-3 pb-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
              Sign-in is off. Anyone who can open this address sees this wall.
            </p>
          )}
        </SidebarFooter>
        </nav>
        <SidebarRail />
      </Sidebar>
  );
}
