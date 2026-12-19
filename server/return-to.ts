// Where to send someone after they sign in, when a page sent them to sign in. Used by the server (accounts.ts) and by the
// sign-in and welcome pages, so both check the same way. Anything that is not a plain path on this site is dropped, so
// a crafted link cannot send a signed-in person to another site (an open redirect).
const PARSE_BASE = "http://statuswire.invalid";
// Pages that make no sense to land on after signing in.
const NOT_TARGETS = /^\/(api|sign-in|welcome)(\/|$|\?|#)/;

export function returnTo(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 512) return null;
  // One leading slash, then not a second one or a backslash (browsers read "/\host" as "//host"). No control
  // characters: browsers strip tabs and newlines, so "/\t/host" would become "//host".
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, PARSE_BASE);
  } catch {
    return null;
  }
  if (url.origin !== PARSE_BASE) return null;
  const path = url.pathname + url.search + url.hash;
  // An encoded slash or backslash in the path can be decoded into "//host" by whatever reads it next.
  if (/%2f|%5c/i.test(url.pathname) || path.startsWith("//") || NOT_TARGETS.test(path)) return null;
  return path;
}
