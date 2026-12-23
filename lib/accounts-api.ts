// Calls from the sign-in, welcome, setup, invitation and account settings pages to the accounts server on the same site.
import { inAbout, T } from "@/lib/accounts-text";
import { returnTo } from "@/server/return-to";
export type Answer<T = Record<string, unknown>> = { ok: boolean; status: number; data: T & { error?: string } };

// For asking for a code and checking one: how long to wait for an answer before saying the server could not be reached.
// Only those, where trying again is safe to suggest. A delete that is given up on may have happened.
export const CODE_MS = 20_000;

export async function api<T = Record<string, unknown>>(path: string, body?: unknown, { headers, giveUpMs }: { headers?: Record<string, string>; giveUpMs?: number } = {}): Promise<Answer<T>> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
    signal: giveUpMs ? AbortSignal.timeout(giveUpMs) : undefined,
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, data: { error: "offline" } as T & { error?: string } };
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

// What to say about a request that was refused. instead: another way in, for when they have to wait.
export function said(r: Answer<unknown>, instead?: string) {
  const { error, retryAfter } = r.data as { error?: string; retryAfter?: number };
  if (r.status === 429) return T.tooMany(retryAfter ? inAbout(retryAfter) : null, instead);
  return T.errors[error ?? ""] ?? T.errorFallback;
}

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

// Waiting for a code to be typed in, kept in this tab: a phone often loads the page again when you come back from the mail
// app. Only the address, when the code was asked for and which page asked; never the code. The step comes back while
// the code can still work, and after that only the address does, to fill in the form.
const STEP_KEY = "statuswire:code-step";
const STEP_MS = 5 * 60 * 1000;
export type CodeStep = { to: string; at: number };

export function keepStep(page: "sign-in" | "setup", step: CodeStep | null) {
  try {
    if (step) sessionStorage.setItem(STEP_KEY, JSON.stringify({ page, ...step }));
    else sessionStorage.removeItem(STEP_KEY);
  } catch {}
}

export function keptStep(page: "sign-in" | "setup"): { to: string; step: CodeStep | null } | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(STEP_KEY) ?? "null") as { page?: unknown; to?: unknown; at?: unknown } | null;
    if (kept?.page !== page || typeof kept.to !== "string" || typeof kept.at !== "number") return null;
    const { to, at } = kept;
    return { to, step: Date.now() - at < STEP_MS ? { to, at } : null };
  } catch {
    return null;
  }
}

// The ?next= of the current address, if it is a path on this site.
export const nextFromUrl = () => returnTo(new URLSearchParams(location.search).get("next"));
