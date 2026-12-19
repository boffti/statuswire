// Built only when MODE is owner or accounts (next.config.ts); the sidebar links here in Accounts mode.
import { UsersIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Members · statuswire", robots: { index: false, follow: false } };

export default function Members() {
  return (
    <EmptyPage
      here="members"
      title="Members"
      icon={<UsersIcon strokeWidth={1.5} />}
      heading="The people in your organization"
      action={<Button variant="outline" size="sm" render={<a href="/account" />}>Your account</Button>}
    >
      Who belongs to your organization and the role each person has. Your own organization and role are on your account page.
    </EmptyPage>
  );
}
