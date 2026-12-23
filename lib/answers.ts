"use client";

// What the accounts server last answered on each path, shared by everything on the page that shows it, so the sidebar
// and a settings screen say the same thing and ask once. In memory only: a page load starts again.
import { useEffect, useSyncExternalStore } from "react";
import { api, type Answer } from "@/lib/accounts-api";

export const ME = "/api/me";
export const ORGANIZATIONS = "/api/organizations";

// data: undefined until the first answer, null when the answer was that nobody is signed in. problem: the last request
// got neither; data then still holds the answer before it, if there was one.
export type Known<T> = { data: T | null | undefined; problem?: Answer };
const NOT_YET: Known<never> = { data: undefined };
const known = new Map<string, Known<unknown>>();
const asking = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function ask(...paths: string[]): Promise<unknown> {
  return Promise.all(
    paths.map((path) => {
      const mine: Promise<void> = api(path).then((r) => {
        if (asking.get(path) !== mine) return; // asked again since: that answer is the newer one
        asking.delete(path);
        known.set(path, r.ok ? { data: r.data } : r.status === 401 ? { data: null } : { data: known.get(path)?.data, problem: r });
        // Signed out in another tab, say: everything on the page should know.
        if (r.status === 401 && path !== ME) void ask(ME);
        listeners.forEach((f) => f());
      });
      asking.set(path, mine);
      return mine;
    }),
  );
}

// Everything asked so far on this page, again.
export const askAll = () => ask(...known.keys());

// path null: nothing to ask. once: one answer does for the whole page load; otherwise each screen that opens asks anew
// and shows the last answer meanwhile.
export function useAnswer<T>(path: string | null, once = false): Known<T> {
  const now = useSyncExternalStore<Known<unknown>>(subscribe, () => (path && known.get(path)) || NOT_YET, () => NOT_YET);
  useEffect(() => {
    if (!path || asking.has(path)) return;
    const had = known.get(path);
    if (!(once && had && !had.problem)) void ask(path);
  }, [path, once]);
  return now as Known<T>;
}
