import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { Catalog } from "./catalog";

export const metadata: Metadata = { title: "Catalog · statuswire" };

export default function CatalogPage() {
  return (
    <AppShell here="catalog" title="Catalog">
      <Catalog />
    </AppShell>
  );
}
