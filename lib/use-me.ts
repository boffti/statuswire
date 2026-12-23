"use client";

// Who is signed in, for the sidebar and the wall's header, which show "Sign in" to anyone who is not. One /api/me request
// per page load for both. Loaded only when MODE is not open (components/app-shell.tsx, app/page.tsx).
import { useEffect, useState, useSyncExternalStore } from "react";
import { hintAccount, readHint, subscribeHint } from "@/lib/account-hint";
import { api, type Answer, type Me } from "@/lib/accounts-api";

// Kept only if it got an answer.
let asked: Promise<Answer<Me>> | null = null;

// A 401 turns the hint off only if this browser had it when the page loaded. If another tab turned it on since, someone
// is signing in there right now, and turning it off would leave them looking signed out when they land on the wall.
const hadHint = typeof window !== "undefined" && readHint();

// null: signed out. With sign-up closed, a browser that has never used sign-in here is that without asking the server
// (lib/account-hint.ts). undefined: not known yet, or the server could not be reached, which shows nothing rather than a
// wrong "Sign in".
export function useMe(): Me | null | undefined {
  const hint = useSyncExternalStore<boolean | undefined>(subscribeHint, readHint, () => undefined);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    if (!hint) return;
    const ask = (asked ??= api<Me>("/api/me"));
    void ask.then((r) => {
      if (!r.ok && r.status !== 401 && asked === ask) asked = null;
      if (r.ok || (r.status === 401 && hadHint)) hintAccount(r.ok);
      setMe(r.ok ? r.data : r.status === 401 ? null : undefined);
    });
  }, [hint]);
  return hint === false ? null : me;
}

// The sign-in page, and back to this page after it, unless this is the wall itself (where a sign-in lands anyway). Not the
// part after #: a view link's code stays in the browser (TRUST.md).
export function signInHref() {
  const here = location.pathname + location.search;
  return here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`;
}
