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
      heading="No alert rules"
      action={<Button variant="outline" size="sm" render={<Link href="/" />}>Open the wall</Button>}
    >
      Rules for who hears about an incident, and where. The wall can already notify this browser while it is open: turn it on in the wall&apos;s menu.
    </EmptyPage>
  );
}
