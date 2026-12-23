import type { Metadata } from "next";
import { SettingsText } from "./settings-text";

export const metadata: Metadata = { title: "Settings · statuswire" };

export default function Settings() {
  return <SettingsText />;
}
