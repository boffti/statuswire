import { SlidersHorizontalIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Settings · statuswire" };

// MODE is fixed at build time, so an Open build carries only its own text.
const open = process.env.NEXT_PUBLIC_MODE === "open";

export default function Settings() {
  return (
    <EmptyPage
      here="settings"
      title="Settings"
      icon={<SlidersHorizontalIcon strokeWidth={1.5} />}
      heading={open ? "Sign-in is off" : "Settings for this install"}
      // The account page already holds name, sessions and sign-out: link to it rather than repeat it.
      action={open ? undefined : <Button variant="outline" size="sm" render={<a href="/account" />}>Your account</Button>}
    >
      {open
        ? "Anyone who can open this address sees this wall, and each browser keeps its own. Sign-in is turned on when this copy is built, with MODE set to owner or accounts (docs/self-host-accounts.md)."
        : "Settings for this copy of statuswire. Your name, sessions and sign-out are on your account page."}
    </EmptyPage>
  );
}
