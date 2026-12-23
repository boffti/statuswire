"use client";

// Whether this browser asks the accounts server who is signed in, and shows the account parts (Members, the organization,
// the person). With sign-up open, every browser does: anyone can make an account. With sign-up closed
// (NEXT_PUBLIC_SIGNUP, fixed at build time), only one that has opened a sign-in or account page, or been signed in, here.
// Any other is shown the plain wall with a "Sign in" link (lib/use-me.ts), and asks the server nothing until it is used.
// Stored in this browser only (TRUST.md); it holds "1", nothing about the person. A wrong value shows or hides a menu,
// never grants anything.
import { useEffect, useSyncExternalStore } from "react";

const KEY = "statuswire:account";
const signUpOpen = process.env.NEXT_PUBLIC_SIGNUP === "open";

export const readHint = () => {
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

export const subscribeHint = (f: () => void) => {
  addEventListener("storage", f);
  addEventListener(KEY, f);
  return () => {
    removeEventListener("storage", f);
    removeEventListener(KEY, f);
  };
};

// The page's first HTML is the same for everyone, so it starts without the account parts unless sign-up is open.
export const useAccountHint = () => useSyncExternalStore(subscribeHint, readHint, () => signUpOpen);

// On the sign-in, welcome, account and setup pages (app/(accounts)/layout.accounts.tsx): whoever opens one is signing in
// here, so the wall asks /api/me from then on. A 401 from it, or signing out, turns this off again.
export function KeepAccountHint() {
  useEffect(() => hintAccount(true), []);
  return null;
}
