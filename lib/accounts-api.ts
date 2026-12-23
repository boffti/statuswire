// Calls from the sign-in, welcome, setup, invitation and account settings pages to the accounts server on the same site.
import { T } from "@/lib/accounts-text";
import { returnTo } from "@/server/return-to";
export type Answer<T = Record<string, unknown>> = { ok: boolean; status: number; data: T & { error?: string } };

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<Answer<T>> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, data: { error: "offline" } as T & { error?: string } };
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

// What to say about a request that was refused.
export const said = (r: Answer<unknown>) => T.errors[(r.data as { error?: string }).error ?? ""] ?? (r.status === 429 ? T.errors.too_many_requests : T.errorFallback);

export type Me = {
  user: { name: string; email: string; instanceAdmin: boolean; memberSince: string };
  organization: { name: string; role: string; named: boolean } | null;
  signedInAt: string;
  freshUntil: string;
};
export type Organization = { id: string; name: string; role: string; people: number; active: boolean };
export type Organizations = { organizations: Organization[]; canCreate: boolean };
export type Member = { id: string; name: string; email: string; role: string; you: boolean; canManage: boolean; joinedAt: string };
export type Waiting = { id: string; email: string; role: string; canManage: boolean; invitedAt: string; expiresAt: string };
export type Invitation = { id: string; organization: string; role: string; from: string; email: string; expiresAt: string };
export type Session = { id: string; signedInAt: string; lastUsedAt: string; current: boolean };

export const isManager = (role: string) => role === "owner" || role === "admin";

// Two letters for someone or something with no picture: "Maya Chen" is MC, "maya@example.com" is MA.
export function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]].map((w) => [...w][0]) : [...words[0]].slice(0, 2);
  return letters.join("").toUpperCase();
}

// "today at 6:48 PM", "yesterday", "December 19", "December 19, 2025". time: whether today says the hour.
export function when(iso: string, time = false, now = new Date()) {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now) - day(d)) / 86_400_000);
  if (ago === 0) return time ? `today at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "today";
  if (ago === 1) return "yesterday";
  if (ago === -1) return "tomorrow";
  return date(iso, d.getFullYear() !== now.getFullYear());
}
export const date = (iso: string, year = true) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", ...(year && { year: "numeric" }) });

// The page that sent someone to sign in, kept in this browser while they fetch the emailed link, which opens in a new
// tab. Used once, within 15 minutes, and only if it is a path on this site (server/return-to.ts; the server checks too).
const RETURN_KEY = "statuswire:return-to";
const RETURN_MS = 15 * 60 * 1000;

export function keepReturnTo(path: string | null) {
  try {
    if (path) localStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }));
    else localStorage.removeItem(RETURN_KEY);
  } catch {}
}

export function takeReturnTo(): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(RETURN_KEY) ?? "null") as { path?: unknown; at?: unknown } | null;
    localStorage.removeItem(RETURN_KEY);
    return kept && typeof kept.at === "number" && Date.now() - kept.at < RETURN_MS ? returnTo(kept.path) : null;
  } catch {
    return null;
  }
}

// The ?next= of the current address, if it is a path on this site.
export const nextFromUrl = () => returnTo(new URLSearchParams(location.search).get("next"));
