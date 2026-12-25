// Lets node load the page's own files for test/walls/sync.check.ts: finds "@/…" as Next does, and gives each virtual tab
// (world.ts) its own copy of the files that remember something for as long as a page is open.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const STAND_INS: Record<string, string> = { "@/components/ui/toast": `${root}test/walls/toast.ts`, react: `${root}test/walls/react.ts` };
const PER_TAB = /\/(lib\/(walls|wall-sync|wall-store|account-hint|answers|use-me)|components\/sign-out)\.ts$/;
const tabOf = (url?: string) => /\?tab=\w+$/.exec(url ?? "")?.[0];

registerHooks({
  resolve(spec, context, next) {
    const tab = tabOf(spec) ?? tabOf(context.parentURL);
    let to = STAND_INS[spec] ?? spec.replace(/\?tab=\w+$/, "");
    if (to.startsWith("@/")) to = [".ts", ".tsx"].map((e) => root + to.slice(2) + e).find(existsSync) ?? to;
    const found = next(to !== spec && to.startsWith("/") ? pathToFileURL(to).href : to, context);
    return tab && PER_TAB.test(found.url) ? { ...found, url: found.url + tab } : found;
  },
});
