"use client";

// Whether this browser shows the account parts of the sidebar and the wall's header. With sign-up open, everyone does:
// anyone can make an account. With sign-up closed (NEXT_PUBLIC_SIGNUP, fixed at build time), a visitor could not use a
// "Sign in" link, so the wall looks as it does with sign-in off and asks the accounts server nothing. The account parts
// show only in a browser that has opened a sign-in or account page, or been signed in, here. Stored in this browser only
// (TRUST.md); it holds "1", nothing about the person. A wrong value shows or hides a menu, never grants anything.
import { useEffect, useSyncExternalStore } from "react";

const KEY = "statuswire:account";
export const signUpOpen = process.env.NEXT_PUBLIC_SIGNUP === "open";

const read = () => {
  try {
    return signUpOpen || localStorage.getItem(KEY) === "1";
  } catch {
    return signUpOpen;
  }
};

export function hintAccount(on: boolean) {
  try {
    if (on === (localStorage.getItem(KEY) === "1")) return;
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
    dispatchEvent(new Event(KEY));
  } catch {}
}

const subscribe = (f: () => void) => {
  addEventListener("storage", f);
  addEventListener(KEY, f);
  return () => {
    removeEventListener("storage", f);
    removeEventListener(KEY, f);
  };
};

// The page's first HTML is the same for everyone, so it starts without the account parts unless sign-up is open.
export const useAccountHint = () => useSyncExternalStore(subscribe, read, () => signUpOpen);

// On the sign-in, welcome, account and setup pages (app/(accounts)/layout.accounts.tsx): whoever opens one is signing in
// here, so the wall asks /api/me from then on. A 401 from it, or signing out, turns this off again.
export function KeepAccountHint() {
  useEffect(() => hintAccount(true), []);
  return null;
}
