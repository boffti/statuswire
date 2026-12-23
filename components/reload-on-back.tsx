"use client";

// For pages that leave with a button still spinning: signing in, or off to Google or GitHub. The browser may freeze such a
// page and show it again as it was when the person goes Back, with the spinner and a code that is used up. Loading it
// again shows what is true now.
import { useEffect } from "react";

export function ReloadOnBack() {
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => void (e.persisted && location.reload());
    addEventListener("pageshow", shown);
    return () => removeEventListener("pageshow", shown);
  }, []);
  return null;
}
