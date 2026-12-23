"use client";

// An old address that lives on in links, bookmarks and Google's and GitHub's way back: sends its visitor to the page
// that took over, with whatever came after ?. Asks the accounts server nothing.
import { useEffect } from "react";
import { Spinner } from "@/components/ui/spinner";
import { T } from "@/lib/accounts-text";

export function SendOn({ to }: { to: string }) {
  useEffect(() => location.replace(to + location.search), [to]);
  return (
    <div className="flex justify-center py-24 text-muted-foreground" role="status" aria-label={T.loading}>
      <Spinner />
    </div>
  );
}
