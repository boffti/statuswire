// Calls from the sign-in, welcome, account and setup pages to the accounts server on the same site.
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

export type Me = {
  user: { name: string; email: string; instanceAdmin: boolean };
  organization: { name: string; role: string; named: boolean } | null;
  signedInAt: string;
  freshUntil: string;
};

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
