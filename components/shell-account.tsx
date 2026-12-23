"use client";

// The sidebar's account parts: the organization at the top (Accounts mode) and the signed-in person at the bottom
// (Owner and Accounts modes). Loaded only when MODE is not open (components/app-shell.tsx), so an Open build leaves them out.
import { ChevronsUpDownIcon, LogInIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Named } from "@/components/app-shell";
import { BrandMark } from "@/components/brand-mark";
import { api, type Answer, type Me } from "@/lib/accounts-api";
import { hintAccount, signUpOpen } from "@/lib/account-hint";
import { T } from "@/lib/accounts-text";

// One /api/me request for both parts, kept only if it got an answer. null: signed out (401). undefined: not known yet,
// or the server could not be reached, which shows nothing rather than a wrong "Sign in".
let asked: Promise<Answer<Me>> | null = null;
function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    const ask = (asked ??= api<Me>("/api/me"));
    void ask.then((r) => {
      if (!r.ok && r.status !== 401 && asked === ask) asked = null;
      // Signed in: keep showing the account parts in this browser. Signed out: back to the plain wall (lib/account-hint.ts).
      if (r.ok || r.status === 401) hintAccount(r.ok);
      setMe(r.ok ? r.data : r.status === 401 ? null : undefined);
    });
  }, []);
  return me;
}

const initials = (s: string) => s.trim().slice(0, 2).toUpperCase();

export function ShellOrg() {
  const me = useMe();
  const org = me?.organization;
  const { setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);
  if (!org)
    return (
      <Named label={T.appName}>
        {/* data-brand only once the name is known to stay here (signed out, or no organization): while /api/me is on its
            way, the wall's header keeps its own name rather than hiding it and showing it again. */}
        <SidebarMenuButton size="lg" onClick={close} data-brand={me === undefined ? undefined : ""} aria-label={T.appName} render={<Link href="/" />}>
          <BrandMark />
          <span className="text-[17px] font-medium tracking-tight group-data-[collapsible=icon]:hidden">{T.appName}</span>
        </SidebarMenuButton>
      </Named>
    );
  // ponytail: the name only. Switching organizations comes with HIG-400.
  return (
    <Named label={org.name}>
    <SidebarMenuButton size="lg" onClick={close} render={<Link href="/" />}>
      <Avatar className="size-8 rounded-md text-xs">
        <AvatarFallback className="rounded-md">{initials(org.name)}</AvatarFallback>
      </Avatar>
      <span className="grid min-w-0 leading-tight">
        <span className="truncate font-medium">{org.name}</span>
        <span className="truncate text-xs text-muted-foreground">{T.account.roles[org.role] ?? org.role}</span>
      </span>
    </SidebarMenuButton>
    </Named>
  );
}

export function ShellPerson() {
  const me = useMe();
  if (me === undefined) return null;
  // With sign-up closed, a signed-out visitor is not offered a sign-in they could not use: the owner opens /sign-in.
  if (me === null && !signUpOpen) return null;
  if (me === null) {
    // Back to this page after signing in, unless it is the wall itself (where a sign-in lands anyway). Not the part
    // after #: a view link's code stays in the browser (TRUST.md).
    const here = location.pathname + location.search;
    return (
      <SidebarMenu className="border-t pt-2">
        <SidebarMenuItem>
          <Named label={T.chip.signIn}>
            <SidebarMenuButton render={<a href={here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`} />}>
              <LogInIcon strokeWidth={1.5} />
              <span>{T.chip.signIn}</span>
            </SidebarMenuButton>
          </Named>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  return (
    <SidebarMenu className="border-t pt-2">
      <SidebarMenuItem>
        {/* ponytail: no hover card here: this button already opens the account menu, and one trigger cannot open both.
            Collapsed, it shows the person's initials; their name and email are its accessible name. */}
        <Menu>
          <MenuTrigger render={<SidebarMenuButton size="lg" />}>
            <Avatar className="size-8 text-xs">
              <AvatarFallback>{initials(me.user.name || me.user.email)}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate font-medium">{me.user.name || me.user.email}</span>
              {me.user.name && <span className="truncate text-xs text-muted-foreground">{me.user.email}</span>}
            </span>
            <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" strokeWidth={1.5} />
          </MenuTrigger>
          <MenuPopup side="top" align="start" className="min-w-56">
            <MenuLinkItem href="/account">{T.chip.account}</MenuLinkItem>
            <MenuItem onClick={() => api("/api/auth/sign-out", {}).then(() => (hintAccount(false), location.reload()))}>{T.chip.signOut}</MenuItem>
          </MenuPopup>
        </Menu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
