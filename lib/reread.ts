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
