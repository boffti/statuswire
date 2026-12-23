"use client";

// The account button in the wall's header: "Sign in" for anyone signed out, whether sign-up is open or closed. Signed in,
// the person, but only where there is no sidebar to show them at its foot. Rendered only when MODE is not open
// (app/page.tsx), so an Open build leaves it out.
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { api, type Me } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { hintAccount } from "@/lib/account-hint";
import { signInHref, useMe } from "@/lib/use-me";

const initials = (me: Me) => (me.user.name || me.user.email).trim().slice(0, 2).toUpperCase();

export function AccountChip({ sidebar }: { sidebar: boolean }) {
  const me = useMe();
  if (me === undefined) return null;
  if (me === null)
    return (
      <Button variant="outline" size="sm" data-sign-in className="ml-1.5 max-sm:ml-1 max-sm:text-sm" render={<a href={signInHref()} />}>
        {T.chip.signIn}
      </Button>
    );
  if (sidebar) return null;
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" aria-label={T.chip.account} />}>
        <Avatar className="size-6 text-[10px]">
          <AvatarFallback>{initials(me)}</AvatarFallback>
        </Avatar>
      </MenuTrigger>
      <MenuPopup align="end" className="min-w-48">
        <div className="truncate px-2 py-1.5 text-xs text-muted-foreground">{me.user.email}</div>
        <MenuLinkItem href="/account">{T.chip.account}</MenuLinkItem>
        <MenuItem onClick={() => api("/api/auth/sign-out", {}).then(() => (hintAccount(false), location.reload()))}>{T.chip.signOut}</MenuItem>
      </MenuPopup>
    </Menu>
  );
}
