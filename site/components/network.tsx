// The trust section's artifact: every outside address named in the code, as a browser's network panel would list it.
// Read from outbound.json when the page is built, the same file `pnpm check` holds the code to, so it cannot drift.
import outbound from "../../outbound.json";
import { cn } from "@/lib/utils";

type Row = { address: string; contacted: boolean; what: string };
const rows: Row[] = [
  { address: "the host serving the wall", contacted: true, what: "The page itself and its fonts, and /api/feed, which fetches a feed for you when a vendor's page refuses to be read by a browser." },
  { address: "each vendor's status page", contacted: true, what: "The public status page of each service shown, read straight from your browser. The list is the catalogue in lib/feeds.ts." },
  ...Object.entries(outbound as Record<string, string>).map(([address, what]) => ({ address, what, contacted: !/not a request/i.test(what) })),
].sort((a, b) => Number(b.contacted) - Number(a.contacted));
const contacted = rows.filter((r) => r.contacted).length;

export function NetworkPanel() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card text-[13px]">
      <div className="flex h-10 items-center gap-5 border-b px-4">
        <span className="font-medium">Network</span>
        <span className="text-muted-foreground">Every outside address in the code</span>
        <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums max-sm:hidden">
          {contacted} contacted, {rows.length - contacted} never contacted
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,1.1fr)_96px_minmax(0,2fr)] gap-x-4 border-b px-4 py-2 text-xs text-muted-foreground max-sm:grid-cols-[minmax(0,1fr)_88px]">
        <span>Address</span>
        <span>Contacted</span>
        <span className="max-sm:hidden">What it is for</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li
            key={r.address}
            className={cn(
              "grid grid-cols-[minmax(0,1.1fr)_96px_minmax(0,2fr)] items-baseline gap-x-4 gap-y-1 border-b px-4 py-2.5 last:border-b-0 max-sm:grid-cols-[minmax(0,1fr)_88px]",
              !r.contacted && "text-muted-foreground",
            )}
          >
            <span className="truncate font-mono text-[12.5px]">{r.address}</span>
            <span className="flex items-center gap-2">
              <span className={cn("size-1.5 shrink-0 rounded-full", r.contacted ? "bg-foreground" : "ring-1 ring-muted-foreground ring-inset")} />
              {r.contacted ? "Yes" : "Never"}
            </span>
            <span className="leading-snug text-secondary-foreground max-sm:col-span-2">{r.what}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t bg-background/40 px-4 py-3 font-mono text-xs">
        <span>
          <span className="text-muted-foreground">$</span> pnpm check
        </span>
        <span className="text-sig-ok">outbound: all checks passed</span>
        <span className="font-sans text-muted-foreground sm:ml-auto">Fails if the code names an address that is not on this list</span>
      </div>
    </div>
  );
}
