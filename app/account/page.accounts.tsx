// Where Google and GitHub come back to after Connect, with ?error= when it failed, and where signing in with a code
// ends for someone who tried them first. Both are about the ways to sign in, so that is the screen it sends on to.
import type { Metadata } from "next";
import { SendOn } from "@/components/send-on";

export const metadata: Metadata = { title: "Settings · statuswire", robots: { index: false, follow: false } };

export default function Account() {
  return <SendOn to="/settings/devices" />;
}
