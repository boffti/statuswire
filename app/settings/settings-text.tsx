"use client";

// The settings page's words. On an install with accounts and sign-up closed, a browser that has not used sign-in here
// gets the same page as an install with sign-in off, less the claim that it is off (lib/account-hint.ts).
import { SlidersHorizontalIcon } from "lucide-react";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";
import { useAccountHint } from "@/lib/account-hint";

// MODE is fixed at build time, so an Open build carries only its own text.
const open = process.env.NEXT_PUBLIC_MODE === "open";
const useAccountParts = open ? () => false : useAccountHint;

export function SettingsText() {
  const parts = useAccountParts();
  return (
    <EmptyPage
      here="settings"
      title="Settings"
      icon={<SlidersHorizontalIcon strokeWidth={1.5} />}
      heading={open ? "Sign-in is off" : parts ? "Settings for this install" : "Nothing to set yet"}
      // The account page already holds name, sessions and sign-out: link to it rather than repeat it.
      action={parts ? <Button variant="outline" size="sm" render={<a href="/account" />}>Your account</Button> : undefined}
    >
      {open
        ? "Anyone who can open this address sees this wall, and each browser keeps its own. Sign-in is turned on when this copy is built, with MODE set to owner or accounts (docs/self-host-accounts.md)."
        : parts
          ? "Settings for this copy of statuswire. Your name, sessions and sign-out are on your account page."
          : "Anyone who can open this address sees this wall, and each browser keeps its own."}
    </EmptyPage>
  );
}
