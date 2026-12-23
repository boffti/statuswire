"use client";

// The signed-in indicator in the wall's header. Rendered only when MODE is not open (app/page.tsx), so an Open build
// leaves it out.
import { useEffect, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { api, type Me } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { hintAccount, signUpOpen, useAccountHint } from "@/lib/account-hint";

const initials = (me: Me) => (me.user.name || me.user.email).trim().slice(0, 2).toUpperCase();

// With sign-up closed, shown only in a browser that has used sign-in here (lib/account-hint.ts): anyone else gets the wall
// as it is with sign-in off, and no request to the accounts server.
export function AccountChip() {
  return useAccountHint() ? <Chip /> : null;
}

function Chip() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(
    () =>
      void api<Me>("/api/me").then((r) => {
        if (r.ok || r.status === 401) hintAccount(r.ok);
        setMe(r.ok ? r.data : null);
      }),
    [],
  );

  if (me === undefined) return null;
  if (me === null && !signUpOpen) return null;
  if (me === null) {
    // Back to this address after signing in, unless it is the wall itself (where a sign-in lands anyway). Not the part
    // after #: a view link's code stays in the browser (TRUST.md).
    const here = location.pathname + location.search;
    return (
      <Button variant="ghost" size="sm" render={<a href={here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`} />}>
        {T.chip.signIn}
      </Button>
    );
  }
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
