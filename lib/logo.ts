import { POPULAR, type Source } from "./feeds.ts";

// Where a vendor's logo comes from, or "" for none. Only a catalogue vendor gets one, looked up by its catalogue id with
// the catalogue's own domain. A pasted custom feed never does: its address can be internal, and asking the icon
// service would tell it that address. Kept out of lib/feeds.ts so the outbound check sees this address.
const DOMAIN = new Map(POPULAR.map((s) => [s.id, s.domain ?? new URL(s.page).hostname]));
export const logoUrl = (s: Source) => {
  const domain = DOMAIN.get(s.id);
  return domain ? `https://icons.duckduckgo.com/ip3/${domain}.ico` : "";
};
