import type { Metadata } from "next";
import { WallSettings } from "@/components/walls";

export const metadata: Metadata = { title: "Wall settings · statuswire" };

// One static page for every wall: it reads which wall from its address (?id=) in the browser.
export default function Settings() {
  return <WallSettings />;
}
