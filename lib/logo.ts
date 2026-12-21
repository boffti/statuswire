import { LIVE } from "./live.ts";
import { POPULAR, type Source } from "./feeds.ts";

// Where a vendor's logo comes from, or "" for none (the wall then shows letters). Logos come only from the feed service
// the wall already reads (NEXT_PUBLIC_FEEDS_URL), at /v1/logo/<id>; a build without one shows letters for everyone.
// Only a catalogue vendor gets one, asked for by its catalogue id. A pasted custom feed never does: its address can be
// internal. A vendor the service has no logo for answers 404 and falls back to letters the same way.
const KNOWN = new Set(POPULAR.map((s) => s.id));
export const logoUrl = (s: Source, base = LIVE) => (base && KNOWN.has(s.id) ? `${base}/v1/logo/${encodeURIComponent(s.id)}` : "");

// True when a logo <img> already failed before React was listening. ponytail: the wall and catalogue are prerendered,
// so the browser starts each logo while the page is still plain HTML; a vendor without a logo gets the service's 404,
// Chrome blocks that reply (ERR_BLOCKED_BY_ORB) and the error fires before hydration, so onError never runs and a
// broken-image icon stays where the letters belong. A finished load with no width is that failure. onError still
// covers anything that fails later.
export const failedEarly = (img: Pick<HTMLImageElement, "complete" | "naturalWidth"> | null) => !!img && img.complete && img.naturalWidth === 0;
