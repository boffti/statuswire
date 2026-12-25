"use client";

// Who is signed in, for the sidebar and the wall's header, which show "Sign in" to anyone who is not. One /api/me request
// per page load for both. Loaded only when MODE is not open (components/app-shell.tsx, app/page.tsx).
import { useEffect, useSyncExternalStore } from "react";
import { hintAccount, onSignedOutElsewhere, readHint, saidSignedOut, subscribeHint } from "@/lib/account-hint";
import type { Me } from "@/lib/accounts-api";
import { ask, forget, type Known, ME, useAnswer } from "@/lib/answers";

// Signed out in another tab: what this page was told, or is being told, was for them, and somebody else may be here now.
if (typeof document !== "undefined")
  onSignedOutElsewhere(() => {
    forget();
    if (readHint()) void ask(ME);
  });

// data null: signed out. With sign-up closed, a browser that has never used sign-in here is that without asking the
// server (lib/account-hint.ts). undefined: not known yet, or (with problem) the server could not be reached.
export function useMeKnown(): Known<Me> {
  const hint = useSyncExternalStore<boolean | undefined>(subscribeHint, readHint, () => undefined);
  const known = useAnswer<Me>(hint ? ME : null, true);
  const me = known.data;
  useEffect(() => {
    if (me) hintAccount(true);
    if (me === null) saidSignedOut();
  }, [me]);
  // Signed out in this one: who it was is not to be shown again when the next person signs in, in another tab.
  useEffect(() => {
    if (hint === false) forget();
  }, [hint]);
  return hint === false ? SIGNED_OUT : known;
}
const SIGNED_OUT: Known<Me> = { data: null };

// undefined shows nothing rather than a wrong "Sign in".
export const useMe = () => useMeKnown().data;

// The sign-in page, and back to this page after it, unless this is the wall itself (where a sign-in lands anyway). Not the
// part after #: a view link's code stays in the browser (TRUST.md).
export function signInHref() {
  const here = location.pathname + location.search;
  return here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`;
}
