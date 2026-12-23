// The sign-in, welcome and setup pages. Built only when MODE is owner or accounts (next.config.ts).
import type { Metadata } from "next";
import { AccountsFrame } from "@/components/accounts-frame";
import { ReloadOnBack } from "@/components/reload-on-back";
import { KeepAccountHint } from "@/lib/account-hint";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AccountsLayout({ children }: LayoutProps<"/">) {
  return (
    <AccountsFrame>
      <KeepAccountHint />
      <ReloadOnBack />
      {children}
    </AccountsFrame>
  );
}
