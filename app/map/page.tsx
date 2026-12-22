import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { VendorMap } from "./vendor-map";

export const metadata: Metadata = { title: "Map · statuswire" };

export default function MapPage() {
  return (
    <AppShell here="map" title="Map">
      <VendorMap />
    </AppShell>
  );
}
