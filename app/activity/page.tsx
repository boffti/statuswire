import { ActivityIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Activity · statuswire" };

export default function Activity() {
  return (
    <EmptyPage
      here="activity"
      title="Activity"
      icon={<ActivityIcon strokeWidth={1.5} />}
      heading="Incidents across your services"
      action={<Button variant="outline" size="sm" render={<Link href="/" />}>Open the wall</Button>}
    >
      This page has no incident log. The wall shows what is open now, and its side panel what was resolved lately.
    </EmptyPage>
  );
}
