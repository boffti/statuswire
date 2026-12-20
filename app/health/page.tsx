import type { Metadata } from "next";
import { AppShell, type Here } from "@/components/app-shell";
import { FeedHealth } from "./feed-health";

export const metadata: Metadata = { title: "Feed health · statuswire" };

export default function HealthPage() {
  return (
    // ponytail: no sidebar entry is lit, because Here has no "health" yet; add it there with a nav link.
    <AppShell here={"health" as Here} title="Feed health">
      <FeedHealth />
    </AppShell>
  );
}
