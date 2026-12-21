import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { FeedHealth } from "./feed-health";

export const metadata: Metadata = { title: "Feed health · statuswire" };

export default function HealthPage() {
  return (
    <AppShell here="health" title="Feed health">
      <FeedHealth />
    </AppShell>
  );
}
