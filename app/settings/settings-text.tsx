"use client";

// The settings page's words. On an install with accounts, someone signed in is sent on to their own settings; anyone else
// gets the same page as an install with sign-in off, less the claim that it is off.
import { SlidersHorizontalIcon } from "lucide-react";
import { lazy, Suspense } from "react";
import { EmptyPage } from "@/components/empty-page";
import { useAccountHint } from "@/lib/account-hint";

// MODE is fixed at build time, so an Open build carries only its own text and none of the code that asks.
const open = process.env.NEXT_PUBLIC_MODE === "open";
const useAccountParts = open ? () => false : useAccountHint;
const OwnSettings = open ? null : lazy(() => import("@/components/own-settings"));

export function SettingsText() {
  const parts = useAccountParts();
  return (
    <EmptyPage here="settings" title="Settings" icon={<SlidersHorizontalIcon strokeWidth={1.5} />} heading={open ? "Sign-in is off" : "Nothing to set yet"}>
      {OwnSettings && parts && (
        <Suspense fallback={null}>
          <OwnSettings />
        </Suspense>
      )}
      {open
        ? "Anyone who can open this address sees this wall, and each browser keeps its own. Sign-in is turned on when this copy is built, with MODE set to owner or accounts (docs/self-host-accounts.md)."
        : "Anyone who can open this address sees this wall, and each browser keeps its own."}
    </EmptyPage>
  );
}
