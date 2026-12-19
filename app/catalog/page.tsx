import { LibraryIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyPage } from "@/components/empty-page";
import { Button } from "@/components/ui/button";
import { POPULAR } from "@/lib/feeds";

export const metadata: Metadata = { title: "Catalog · statuswire" };

export default function Catalog() {
  return (
    <EmptyPage
      here="catalog"
      title="Catalog"
      icon={<LibraryIcon strokeWidth={1.5} />}
      heading={`${POPULAR.length} status pages this copy knows`}
      action={<Button variant="outline" size="sm" render={<Link href="/" />}>Open the wall</Button>}
    >
      The services you can put on a wall. To add one, or to paste any RSS or Atom feed, use Add services on the wall.
    </EmptyPage>
  );
}
