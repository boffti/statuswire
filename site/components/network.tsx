// The trust section's artifact: every connection statuswire makes, as a browser's network panel would list it.
// The outside hosts come from outbound.json, the file `pnpm check` holds the code to, so a new one shows up here.
// The words are for people; a host without its own line here falls back to the file's note.
import outbound from "../../outbound.json";

const PLAIN: Record<string, string> = {
  "icons.duckduckgo.com": "Logos, one per catalogue service on your wall. A feed you paste gets none",
  "feeds.statuswire.foo": "Every service's state in one request. A copy you run uses it only if you turn it on",
};

const rows = [
  ["your wall's own address", "The page. A copy you run also reads, for you, the status pages that refuse a browser"],
  ["each vendor's status page", "Its public status, read straight from your browser"],
  ...Object.entries(outbound as Record<string, string>)
    .filter(([, note]) => !/not a request/i.test(note))
    .map(([host, note]) => [host, PLAIN[host] ?? note]),
];

export function NetworkPanel() {
  return (
    <div className="self-start overflow-hidden rounded-xl border bg-card text-[13px]">
      <div className="flex h-10 items-center gap-5 border-b px-4">
        <span className="font-medium">Network</span>
        <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">{rows.length} connections</span>
      </div>
      <ul>
        {rows.map(([address, what]) => (
          <li key={address} className="grid gap-x-6 gap-y-1 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
            <span className="truncate font-mono text-[12.5px]">{address}</span>
            <span className="text-secondary-foreground">{what}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t bg-background/40 px-4 py-3 font-mono text-xs">
        <span className="font-sans text-muted-foreground">
          <code className="font-mono text-foreground">pnpm check</code> fails if the code names an address missing from this list
        </span>
      </div>
    </div>
  );
}
