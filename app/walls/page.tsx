import type { Metadata } from "next";
import { WallsList } from "@/components/walls";

export const metadata: Metadata = { title: "Walls · statuswire" };

export default function Walls() {
  return <WallsList />;
}
