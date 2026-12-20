import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Activity } from "./activity";

export const metadata: Metadata = { title: "Activity · statuswire" };

export default function ActivityPage() {
  return (
    <AppShell here="activity" title="Activity">
      <Activity />
    </AppShell>
  );
}
