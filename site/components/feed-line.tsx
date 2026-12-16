"use client";

// The footer's one live line: how fresh the feed this page is built on is, from the same snapshot as everything else.
import { useEffect, useState } from "react";
import { Signal } from "@/components/wall";
import { snapshot } from "~/lib/feed";

export function FeedLine() {
  const [feed, setFeed] = useState<{ at: number; total: number; unread: number } | null | undefined>();
  const [now, setNow] = useState(0);
  useEffect(() => {
    const read = () =>
      snapshot().then(
        ({ now: snap, sources }) => {
          setFeed({ at: Date.parse(snap.at), total: sources.length, unread: Object.values(snap.vendors).filter((v) => v.unread).length });
          setNow(Date.now());
        },
        () => setFeed(null),
      );
    read();
    const t = setInterval(() => setNow(Date.now()), 5_000);
    const r = setInterval(read, 60_000);
    return () => {
      clearInterval(t);
      clearInterval(r);
    };
  }, []);
  if (feed === undefined) return <span>&nbsp;</span>;
  if (!feed) return <span>The feed could not be read just now</span>;
  const s = Math.max(0, Math.round((now - feed.at) / 1000));
  return (
    <span className="flex items-center gap-2 tabular-nums">
      <Signal state={s < 300 ? "ok" : "maintenance"} />
      Feed updated {s < 90 ? `${s}s` : `${Math.round(s / 60)}m`} ago, reading {feed.total} services{feed.unread ? `, ${feed.unread} not readable right now` : ""}
    </span>
  );
}
