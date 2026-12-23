import type { Metadata } from "next";
import { AccountsFrame } from "@/components/accounts-frame";
import { InvitationPage } from "@/components/invitation";

export const metadata: Metadata = { title: "Invitation · statuswire", robots: { index: false, follow: false } };

export default function Invitation() {
  return (
    <AccountsFrame>
      <InvitationPage />
    </AccountsFrame>
  );
}
