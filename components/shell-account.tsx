"use client";

// The sidebar's account parts: the organization at the top, and switching to another (Accounts mode), and the signed-in
// person at the bottom (Owner and Accounts modes). Loaded only when MODE is not open (components/app-shell.tsx), so an
// Open build leaves them out.
import { ChevronsUpDownIcon, LogInIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Named } from "@/components/app-shell";
import { BrandMark } from "@/components/brand-mark";
import { api, initials, type Organizations, said } from "@/lib/accounts-api";
import { ask, ME, ORGANIZATIONS, useAnswer } from "@/lib/answers";
import { hintAccount } from "@/lib/account-hint";
import { T } from "@/lib/accounts-text";
import { toastManager } from "@/components/ui/toast";
import { signInHref, useMe } from "@/lib/use-me";

export function ShellOrg() {
  const me = useMe();
  const org = me?.organization;
  const { setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);
  const [open, setOpen] = useState(false);
  // Asked for when the menu first opens, so a page load costs nothing extra.
  const { data, problem } = useAnswer<Organizations>(open ? ORGANIZATIONS : null);
  async function change(id: string) {
    const r = await api(`/api/organizations/${encodeURIComponent(id)}/open`, {});
    if (!r.ok) toastManager.add({ title: said(r), type: "error" });
    await ask(ME, ORGANIZATIONS);
  }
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
  // ponytail: no hover card here either (see ShellPerson): the button opens the menu, and its accessible name says both.
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger render={<SidebarMenuButton size="lg" aria-label={T.chip.switchTo(org.name)} />}>
        <Avatar className="size-8 rounded-md text-xs">
          <AvatarFallback className="rounded-md">{initials(org.name)}</AvatarFallback>
        </Avatar>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate font-medium">{org.name}</span>
          <span className="truncate text-xs text-muted-foreground">{T.roles[org.role] ?? org.role}</span>
        </span>
        <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" strokeWidth={1.5} />
      </MenuTrigger>
      <MenuPopup align="start" className="w-64">
        {data ? (
          <MenuRadioGroup value={data.organizations.find((o) => o.active)?.id ?? null} onValueChange={(id: string) => void change(id)}>
            {data.organizations.map((o) => (
              <MenuRadioItem key={o.id} value={o.id} closeOnClick>
                <span className="grid min-w-0 py-0.5 leading-tight">
                  <span className="truncate">{o.name}</span>
                  <span className="text-xs text-muted-foreground">{T.roles[o.role] ?? o.role}</span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        ) : (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{problem ? said(problem) : T.loading}</p>
        )}
        <MenuSeparator />
        <MenuLinkItem href="/settings/general">{T.chip.settings}</MenuLinkItem>
        {data?.canCreate && <MenuLinkItem href="/settings/organizations?new=1">{T.organizations.make}</MenuLinkItem>}
      </MenuPopup>
    </Menu>
  );
}

export function ShellPerson() {
  const me = useMe();
  // Not known yet: the height of the "Sign in" row, so Settings above it does not move when that shows.
  if (me === undefined) return <div aria-hidden className="h-10.25" />;
  if (me === null)
    return (
      <SidebarMenu className="border-t pt-2">
        <SidebarMenuItem>
          <Named label={T.chip.signIn}>
            <SidebarMenuButton render={<a href={signInHref()} />}>
              <LogInIcon strokeWidth={1.5} />
              <span>{T.chip.signIn}</span>
            </SidebarMenuButton>
          </Named>
        </SidebarMenuItem>
      </SidebarMenu>
    );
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
            <MenuLinkItem href="/settings/profile">{T.chip.account}</MenuLinkItem>
            <MenuItem onClick={() => api("/api/auth/sign-out", {}).then(() => (hintAccount(false), location.reload()))}>{T.chip.signOut}</MenuItem>
          </MenuPopup>
        </Menu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
