// The account settings screens, in one frame that stays while moving between them. Built only when MODE is owner or
// accounts; the ones about organizations (page.organizations.tsx) only when it is accounts (next.config.ts).
import type { Metadata } from "next";
import { SettingsFrame } from "@/components/settings";

export const metadata: Metadata = { title: "Settings · statuswire", robots: { index: false, follow: false } };

export default function AccountSettings({ children }: { children: React.ReactNode }) {
  return <SettingsFrame>{children}</SettingsFrame>;
}
