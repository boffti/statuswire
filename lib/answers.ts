"use client";

// What the accounts server last answered on each path, shared by everything on the page that shows it, so the sidebar
// and a settings screen say the same thing and ask once. In memory only: a page load starts again.
import { useEffect, useSyncExternalStore } from "react";
import { api, type Answer, isMe, type Me, OFFLINE } from "@/lib/accounts-api";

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

const shown = new Set<{ path: string }>(); // what each screen on the page is showing

// What was answered to one person, or is still on its way to them, is not for the next, nor for nobody.
export function forget(but?: string) {
  for (const all of [known, asking]) for (const path of [...all.keys()]) if (path !== but) all.delete(path);
  listeners.forEach((f) => f());
}
export const lastMe = () => known.get(ME)?.data as Me | null | undefined;
function onceWas(before: Me | null | undefined) {
  const now = lastMe();
  if (before === undefined) return;
  if (before?.user.id === now?.user.id) {
    // Another organization is open, opened in another tab say: the list says which.
    if (before?.organization?.id !== now?.organization?.id && known.has(ORGANIZATIONS)) void ask(ORGANIZATIONS);
    return;
  }
  forget(ME);
  if (now) void ask(...new Set([...shown].map((s) => s.path).filter((path) => path !== ME)));
}

export function ask(...paths: string[]): Promise<unknown> {
  return Promise.all(
    paths.map((path) => {
      const mine: Promise<void> = api(path).then((said) => {
        const r = said.ok && path === ME && !isMe(said.data) ? OFFLINE : said;
        if (asking.get(path) !== mine) return; // asked again since: that answer is the newer one
        asking.delete(path);
        const before = lastMe();
        known.set(path, r.ok ? { data: r.data } : r.status === 401 ? { data: null } : { data: known.get(path)?.data, problem: r });
        if (path === ME) onceWas(before);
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
    if (!path) return;
    const here = { path };
    shown.add(here);
    return () => void shown.delete(here);
  }, [path]);
  useEffect(() => {
    if (!path || asking.has(path)) return;
    const had = known.get(path);
    if (!(once && had && !had.problem)) void ask(path);
  }, [path, once]);
  return now as Known<T>;
}
