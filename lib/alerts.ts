// Alerts to Slack, Discord or any webhook, kept by the feed service (NEXT_PUBLIC_FEEDS_URL, /v1/alerts). There is no
// account: the browser keeps each subscription's id and manage key in localStorage, and only that key can read, change
// or delete it. The stop link in every message carries a second key, after the `#`, that can only delete.
// Reads and writes `statuswire:alerts` (localStorage) and, during an Add to Slack or Discord sign-in,
// `statuswire:alerts-oauth` (sessionStorage). Sends only to the feed service, and the browser to Slack's or Discord's
// own consent page.
import { LIVE } from "./live.ts";

export type Kind = "slack" | "discord" | "json";
export type Provider = "slack" | "discord";
// One subscription as this browser keeps it. `wall`: the wall its vendor list was copied from.
export type Kept = { id: string; manage: string; hint: string; kind: Kind; channel?: string; vendors: string[]; wall?: string };
export type Status = { id: string; hint: string; kind: Kind; channel: string | null; vendors: string[]; paused: string | null; last: { at: string; status: number } | null; dropped: number; created_at: string };
export type Created = { id: string; manage: string; hint: string; kind: Kind; channel?: string; secret?: string };
export type Info = { on: boolean; slack?: string; discord?: string };
type Pending = { state: string; provider: Provider; vendors: string[]; wall?: string };

export const KEPT_KEY = "statuswire:alerts";
export const OAUTH_KEY = "statuswire:alerts-oauth";
export const MAX_VENDORS = 100;
export const NAME: Record<Provider, string> = { slack: "Slack", discord: "Discord" };

// ---------- the feed service ----------

// `status`: the HTTP status, or 0 when the feed service could not be reached.
export class AlertsError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.key) headers.authorization = `Bearer ${init.key}`;
  let res: Response;
  try {
    res = await fetch(`${LIVE}/v1/alerts${path}`, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new AlertsError("The feed service could not be reached. Try again in a moment.", 0);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AlertsError(typeof body?.error === "string" ? body.error : `The feed service answered ${res.status}.`, res.status);
  return body as T;
}

export const info = () => call<Info>("");
export const create = (body: { vendors: string[]; url?: string; provider?: Provider; code?: string; redirect_uri?: string }) => call<Created>("", { method: "POST", body });
export const status = (k: Kept) => call<Status>(`/${encodeURIComponent(k.id)}`, { key: k.manage });
export const setVendors = (k: Kept, vendors: string[]) => call<Status>(`/${encodeURIComponent(k.id)}`, { method: "PATCH", body: { vendors }, key: k.manage });
export const test = (k: Kept) => call<{ ok: true }>(`/${encodeURIComponent(k.id)}/test`, { method: "POST", key: k.manage });
// `key`: the manage key, or the stop key from a message's stop link.
export const remove = (id: string, key: string) => call<void>(`/${encodeURIComponent(id)}`, { method: "DELETE", key });

// ---------- this browser ----------

// Whatever is stored, as a list of subscriptions: damaged JSON or an entry without an id and key reads as nothing.
export function parseKept(raw: string | null): Kept[] {
  let list: unknown;
  try {
    list = raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.filter((k): k is Kept => !!k && typeof k.id === "string" && typeof k.manage === "string").map((k) => ({ ...k, hint: typeof k.hint === "string" ? k.hint : "", vendors: Array.isArray(k.vendors) ? k.vendors : [] }));
}
export const readKept = () => parseKept(localStorage.getItem(KEPT_KEY));
const CHANGED = "statuswire:alerts-changed";
export function writeKept(list: Kept[]) {
  localStorage.setItem(KEPT_KEY, JSON.stringify(list));
  dispatchEvent(new Event(CHANGED));
}
// For useSyncExternalStore: a change saved in this tab, or in another (the storage event).
export function onKept(f: () => void) {
  addEventListener(CHANGED, f);
  addEventListener("storage", f);
  return () => (removeEventListener(CHANGED, f), removeEventListener("storage", f));
}

// The same vendors, in any order.
export const sameVendors = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// ---------- Add to Slack, Add to Discord ----------

// 32 random bytes, base64url. getRandomValues works on plain http too, where a self-hosted copy may be served.
export function newState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// The service's own consent page, asking only to post to one channel the person picks.
export function authorizeUrl(provider: Provider, clientId: string, redirectUri: string, state: string): string {
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  return provider === "slack"
    ? `https://slack.com/oauth/v2/authorize?${q({ client_id: clientId, scope: "incoming-webhook", redirect_uri: redirectUri, state })}`
    : `https://discord.com/oauth2/authorize?${q({ response_type: "code", client_id: clientId, scope: "webhook.incoming", redirect_uri: redirectUri, state })}`;
}
export const redirectUri = (origin: string) => `${origin}/alerts`;

export function startSignIn(provider: Provider, clientId: string, vendors: string[], wall?: string) {
  const state = newState();
  sessionStorage.setItem(OAUTH_KEY, JSON.stringify({ state, provider, vendors, wall } satisfies Pending));
  location.assign(authorizeUrl(provider, clientId, redirectUri(location.origin), state));
}

// What the service sent back in the page's query string, checked against the sign-in this tab started.
// null: the address holds no sign-in answer.
export type Return = null | { error: string } | { provider: Provider; code: string; vendors: string[]; wall?: string };
export function readReturn(search: string, stored: string | null): Return {
  const q = new URLSearchParams(search);
  const code = q.get("code");
  const error = q.get("error");
  const state = q.get("state");
  if (!code && !error) return null;
  let pending: Pending | null = null;
  try {
    pending = stored ? JSON.parse(stored) : null;
  } catch {}
  const ok = !!pending && typeof pending.state === "string" && pending.state.length > 0 && pending.state === state && (pending.provider === "slack" || pending.provider === "discord");
  if (!ok) return { error: "This sign-in was not started in this tab, so it was not used. Nothing was added. Try the button again." };
  const name = NAME[pending!.provider];
  if (error) return { error: error === "access_denied" ? `${name} was not given permission. Nothing was added.` : `${name} answered "${error}". Nothing was added.` };
  return { provider: pending!.provider, code: code!, vendors: Array.isArray(pending!.vendors) ? pending!.vendors : [], wall: pending!.wall };
}

// `#stop=<id>.<stop key>`, from the link in every alert.
export function parseStop(hash: string): { id: string; key: string } | null {
  const m = /^#stop=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(hash);
  return m ? { id: m[1], key: m[2] } : null;
}
