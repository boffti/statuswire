// Calls from the sign-in, welcome, setup, invitation and account settings pages to the accounts server on the same site.
import { inAbout, T } from "@/lib/accounts-text";
import { returnTo } from "@/server/return-to";
export type Answer<T = Record<string, unknown>> = { ok: boolean; status: number; data: T & { error?: string } };

// For asking for a code and checking one: how long to wait for an answer before saying the server could not be reached.
// Only those, where trying again is safe to suggest. A delete that is given up on may have happened.
export const CODE_MS = 20_000;

// No answer, or none that can be read.
export const OFFLINE: Answer = { ok: false, status: 0, data: { error: "offline" } };

export async function api<T = Record<string, unknown>>(path: string, body?: unknown, { headers, giveUpMs, keepalive }: { headers?: Record<string, string>; giveUpMs?: number; keepalive?: boolean } = {}): Promise<Answer<T>> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
    keepalive,
    signal: giveUpMs ? AbortSignal.timeout(giveUpMs) : undefined,
  }).catch(() => null);
  if (!res) return OFFLINE as Answer<T>;
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  // Said yes, but the rest was cut off or is something else's page: whatever was asked may have happened or not.
  if (res.ok && (!data || typeof data !== "object")) return OFFLINE as Answer<T>;
  return { ok: res.ok, status: res.status, data: data ?? ({} as T & { error?: string }) };
}

// The error of a step that was not taken, because walls with changes not saved yet would go with it.
export const UNSAVED = "unsaved";
// What to say about a request that was refused. instead: another way in, for when they have to wait.
export function said(r: Answer<unknown>, instead?: string) {
  const { error, retryAfter, names } = r.data as { error?: string; retryAfter?: number; names?: string };
  // Not from the server: leaving() in lib/wall-sync.ts, asked for the second time.
  if (error === UNSAVED) return `${T.walls.leaving(names ?? "")}. ${T.walls.leavingWhat}`;
  if (r.status === 429) return T.tooMany(retryAfter ? inAbout(retryAfter) : null, instead);
  return T.errors[error ?? ""] ?? T.errorFallback;
}

export type Me = {
  user: { id: string; name: string; email: string; instanceAdmin: boolean; memberSince: string };
  organization: { id: string; name: string; role: string; named: boolean } | null;
  signedInAt: string;
  freshUntil: string;
};
// Whose walls a page shows, and who may see them, hangs on this answer: one that is not whole is no answer.
export function isMe(x: unknown): x is Me {
  const { user, organization: o } = x as Partial<Me>;
  return typeof user?.id === "string" && (o === null || [o?.id, o?.name, o?.role].every((v) => typeof v === "string"));
}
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
