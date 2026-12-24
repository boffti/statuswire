"use client";

// How well each vendor's status page is being read: totals, a sortable table, and what this record cannot say.
// Reads: with NEXT_PUBLIC_FEEDS_URL set, the feed service's /v1/health.json, the same service the wall already reads
// current.json from. Stores nothing. Sends nothing else. A build with no feed service reads every page from the
// browser itself, so it has no record to show and says so.
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, Hint, Logo, utcDay, utcTime } from "@/components/wall";
import { type Health, loadHealth, type Row, type SortKey, sortRows, type Status, stopped, untried } from "@/lib/feed-health";
import { POPULAR } from "@/lib/feeds";
import { LIVE } from "@/lib/live";
import { cn } from "@/lib/utils";

const NAME = new Map(POPULAR.map((p) => [p.id, p]));
const DOT: Record<Status, string> = { working: "bg-sig-ok", failing: "bg-sig-down", stale: "bg-muted-foreground/50" };
const WORD: Record<Status, string> = { working: "Working", failing: "Failing", stale: "Stale" };
const SAYS: Record<Status, string> = {
  working: "the last read of the page worked",
  failing: "reads have failed for under an hour",
  stale: "reads have failed for an hour or more, or never worked",
};
const when = (s: string) => `${utcDay(new Date(s))}, ${utcTime(new Date(s))}`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const pct = (n: number) => `${Math.floor(n * 1000) / 10}%`;

export function FeedHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "status", dir: 1 });
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!LIVE) return;
    loadHealth(LIVE)
      .then((h) => {
        setHealth(h);
        setNow(Date.now());
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const rows = useMemo(() => {
    if (!health) return [];
    const all: Row[] = Object.entries(health.vendors).map(([id, v]) => ({ ...v, id, name: NAME.get(id)?.name ?? id }));
    return sortRows(all, sort.key, sort.dir);
  }, [health, sort]);

  if (!LIVE)
    return (
      <Notice title="No feed service on this copy">
        {process.env.NEXT_PUBLIC_NO_RELAY
          ? "This copy reads each status page from your browser, so there is no reading record to show. A copy built with NEXT_PUBLIC_FEEDS_URL shows its feed service’s record here."
          : "This copy reads each status page from your browser, so there is no reading record to show. A copy started with FEEDS_URL shows its feed service’s record here."}
      </Notice>
    );
  if (error) return <Notice title="The reading record could not be loaded">{error}</Notice>;
  if (!health)
    return (
      <div className="space-y-3 p-5">
        <Skeleton className="h-24 w-full" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );

  const off = stopped(health, now);
  const waiting = rows.filter(untried).length;
  const head = (key: SortKey, label: string, className?: string) => (
    <TableHead className={className} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <Button variant="ghost" size="xs" className="-ml-2 font-medium" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : key === "status" || key === "name" ? 1 : -1 }))}>
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUpIcon /> : <ArrowDownIcon />)}
      </Button>
    </TableHead>
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 p-5">
      <section className="space-y-3">
        <p className="text-sm text-muted-foreground">
          How well statuswire&rsquo;s reader can read each vendor&rsquo;s own status page. It says nothing about whether the services themselves work.
        </p>
        <div className={cn("grid grid-cols-3 border", off && "opacity-60")}>
          {(["working", "failing", "stale"] as const).map((s, i) => (
            <div key={s} className={cn("space-y-1 p-4", i && "border-l")}>
              <p className="flex items-baseline gap-2 leading-none">
                <span className="text-[44px] font-medium tracking-tight tabular-nums">{health.totals[s] - (s === "stale" ? waiting : 0)}</span>
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className={cn("size-2 shrink-0 rounded-full", DOT[s])} />
                  {s}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">{cap(SAYS[s])}</p>
            </div>
          ))}
        </div>
        <p className={cn("text-xs", off ? "text-sig-down" : "text-muted-foreground")}>
          {health.published
            ? off
              ? `The reader last published ${ago(new Date(health.published), now)}. It has stopped, so none of this is current.`
              : `The reader last published ${ago(new Date(health.published), now)}. This record was built ${ago(new Date(health.at), now)}.`
            : "The reader has not published yet, so none of this is current."}
        </p>
        {waiting > 0 && (
          <p className="text-xs text-muted-foreground">
            {waiting} not read yet. A reader that has just started comes to every vendor within about 5 minutes.
          </p>
        )}
      </section>

      <Table>
        <TableHeader>
          <TableRow>
            {head("name", "Vendor")}
            {head("status", "Reading")}
            {head("failing", "Failing since")}
            {head("failure", "Last failure")}
            {head("readable", `Readable, last ${health.days} days`, "w-56")}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const source = NAME.get(r.id);
            return (
              <TableRow key={r.id}>
                <TableCell>
                  <span className="flex items-center gap-2">
                    {source && <Logo source={source} small sheet />}
                    {source ? (
                      <a href={source.page} target="_blank" rel="noreferrer" className="hover:underline">
                        {r.name}
                      </a>
                    ) : (
                      r.name
                    )}
                  </span>
                </TableCell>
                <TableCell>
                  <Hint
                    render={
                      <span className="inline-flex cursor-default items-center gap-1.5">
                        <span className={cn("size-2 shrink-0 rounded-full", DOT[r.status])} />
                        {untried(r) ? "Not read yet" : WORD[r.status]}
                      </span>
                    }
                  >
                    <span className="font-medium">{untried(r) ? "Not read yet" : `${WORD[r.status]}${r.never_read ? ", never read" : ""}`}</span>
                    {!untried(r) && <span className="text-muted-foreground">{r.never_read ? "No read of this page has worked yet" : cap(SAYS[r.status])}</span>}
                    {r.reason && <span>{r.reason}</span>}
                  </Hint>
                </TableCell>
                <TableCell className="text-muted-foreground">{r.failing_since ? ago(new Date(r.failing_since), now) : r.never_read ? "Never read" : "—"}</TableCell>
                <TableCell>
                  {r.last_failure ? (
                    <Hint render={<span className="cursor-default text-muted-foreground underline decoration-dotted underline-offset-4">{ago(new Date(r.last_failure.at), now)}</span>}>
                      <span className="font-medium">{when(r.last_failure.at)}</span>
                      <span>{r.last_failure.reason}</span>
                    </Hint>
                  ) : (
                    <span className="text-muted-foreground">None recorded</span>
                  )}
                </TableCell>
                <TableCell>
                  {r.readable === undefined ? (
                    <span className="text-muted-foreground">No record</span>
                  ) : (
                    <Hint
                      render={
                        <span className="flex cursor-default items-center gap-3">
                          <Meter value={r.readable * 100} className="w-24" aria-label={`${r.name} readable`}>
                            <MeterTrack>
                              <MeterIndicator />
                            </MeterTrack>
                          </Meter>
                          <span className="tabular-nums">{pct(r.readable)}</span>
                        </span>
                      }
                    >
                      <span className="font-medium">{pct(r.readable)} of the time{r.since && ` since ${when(r.since)}`}</span>
                      <span className="text-muted-foreground">A share of time, not of reads: the reader logs only when a read starts or stops failing.</span>
                    </Hint>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <section className="max-w-2xl space-y-2 text-sm">
        <h2 className="font-medium">What this cannot tell you</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>It is about reading status pages, not about the services. A page that reads fine can still be late, or say nothing during an outage.</li>
          <li>The reader keeps a row each time a vendor&rsquo;s state changes, not one per read. So it knows when reads started and stopped failing, but not the exact time of the last good read of a working page. While the reader runs, that is within the last few minutes.</li>
          <li>&ldquo;Readable&rdquo; is the share of time the page could be read, not the share of reads that worked.</li>
          <li>A failure is marked when the read that failed was stored, so times are as close as the reader&rsquo;s pace: every few minutes, and every minute in an incident.</li>
          <li>Where the record is younger than {health.days} days, the share covers only the time since the vendor was first logged.</li>
        </ul>
      </section>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
