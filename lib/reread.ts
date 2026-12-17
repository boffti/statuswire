// The wall and the landing page: which services need their 30 days read again from the feed. Every read is billed, so a
// service is read once, then again only when its entry in current.json changes. The entry carries the state and every
// event's time and phase, so comparing the whole entry catches any change the snapshot can show.
// ponytail: an edit to an older, closed incident (a postmortem added later) leaves the entry as it was, so it shows
// only after a reload. Key on the vendor file's own change time if the feed ever publishes one.
export const entryKey = (entry: unknown) => JSON.stringify(entry ?? null);

// `read` maps each service to the entry key its 30 days were last read against.
export function toReread(ids: string[], vendors: Record<string, unknown>, read: Record<string, string>): string[] {
  return ids.filter((id) => read[id] !== entryKey(vendors[id]));
}

// One read per service per entry, shared by every caller: `read` runs only when the service was never read, its entry
// changed, or its last read failed. Callers asking about the same entry get the same read, even while it is in flight.
// `fresh` says whether this call started the read.
export function keptReads<T>(failed: (r: T) => boolean) {
  const kept = new Map<string, { key: string; p: Promise<T> }>();
  return (id: string, entry: unknown, read: () => Promise<T>): { p: Promise<T>; fresh: boolean } => {
    const had = kept.get(id);
    if (had && !toReread([id], { [id]: entry }, { [id]: had.key }).length) return { p: had.p, fresh: false };
    const mine = { key: entryKey(entry), p: read() };
    kept.set(id, mine);
    const drop = () => void (kept.get(id) === mine && kept.delete(id));
    mine.p.then((r) => failed(r) && drop(), drop);
    return { p: mine.p, fresh: true };
  };
}
