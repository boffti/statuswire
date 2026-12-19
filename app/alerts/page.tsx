import { BellIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Alerts · statuswire" };

export default function Alerts() {
  return (
    <EmptyPage
      here="alerts"
      title="Alerts"
      icon={<BellIcon strokeWidth={1.5} />}
      heading="Who hears about an incident, and where"
      action={<Button variant="outline" size="sm" render={<Link href="/" />}>Open the wall</Button>}
    >
      This page has no alert rules. The wall can notify this browser about new and resolved incidents while it is open: turn it on in the wall&apos;s menu.
    </EmptyPage>
  );
}
