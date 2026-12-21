import type { Metadata } from "next";
import { Alerts } from "./alerts";

export const metadata: Metadata = { title: "Alerts · statuswire" };

// One static page: which wall (?wall=), a sign-in coming back (?code=&state=) and a stop link (#stop=) are read in the browser.
export default function AlertsPage() {
  return <Alerts />;
}
