import type { Metadata } from "next";
import { SendOn } from "@/components/send-on";

export const metadata: Metadata = { title: "Settings · statuswire", robots: { index: false, follow: false } };

export default function Members() {
  return <SendOn to="/settings/members" />;
}
