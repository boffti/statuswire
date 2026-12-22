"use client";

// "What happened while you were away": the app's own activity lanes and log rows (components/lanes.tsx) for eight
// services over 30 days. Read once each, when the section comes near the screen, and again only when a service's
// snapshot entry changes. A click opens the vendor's own status page. Vendor text is rendered as text only.
import { useEffect, useMemo, useState } from "react";
import { HATCH, idOf, Lanes, type Link2, type Read, Row } from "@/components/lanes";
import type { Result } from "@/components/wall";
import { activity, ALL } from "@/lib/activity";
import type { Source } from "@/lib/feeds";
import { useNear } from "~/lib/near";

const ROWS = 4; // about as tall as eight lanes
const link: Omit<Link2, "hot" | "setHot"> = {
  onOpen: (s) => /^https:\/\//.test(s.page) && window.open(s.page, "_blank", "noopener"),
  hint: (s) => `Click to open ${s.name}\u2019s status page`,
};

// `version` changes when one of these services' snapshot entries does.
export function Activity({ sources, version, load, tick }: { sources: Source[]; version: string; load: (s: Source) => Promise<Result>; tick: number }) {
  const [ref, near] = useNear();
  const [reads, setReads] = useState<Record<string, Read>>({});
  const [hot, setHot] = useState<string | null>(null);

  useEffect(() => {
    if (!near) return;
    for (const s of sources) load(s).then((r) => setReads((x) => ({ ...x, [s.id]: r.feed ? { feed: r.feed } : { error: r.error ?? "Not read" } })));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` says when a service has something new; `sources` and `load` are rebuilt with every snapshot
  }, [near, version]);

  const log = useMemo(() => activity(sources, Object.fromEntries(Object.entries(reads).flatMap(([id, r]) => ("feed" in r ? [[id, r.feed.items]] : []))), ALL, tick), [sources, reads, tick]);
  const entries = [...log.open, ...log.upcoming, ...log.past];
  // The latest rows wait for every service, so they never reorder as reads arrive.
  const latest = sources.every((s) => reads[s.id]) ? [...log.open, ...log.past].slice(0, ROWS) : [];
  const both = { ...link, hot, setHot };

  return (
    <div ref={ref} className="grid items-start gap-x-8 gap-y-10 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
        <Lanes sources={sources} reads={reads} entries={entries} upcoming={log.upcoming} days={ALL.days} now={tick} link={both} />
        <p className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <span className="h-3 w-5 rounded-[2px] bg-sig-down/45" /> Incident
          </span>
          <span className="flex items-center gap-2">
            <span className={`h-3 w-5 rounded-[2px] ${HATCH}`} /> Maintenance
          </span>
        </p>
      </div>
      <div className="flex min-h-[340px] min-w-0 flex-col gap-px border bg-border">
        {latest.map((e) => (
          <Row key={idOf(e)} entry={e} now={tick} link={both} byDay={false} />
        ))}
        <div className="flex-1 bg-background" />
      </div>
    </div>
  );
}
