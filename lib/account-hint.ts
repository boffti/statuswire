"use client";

// Whether this browser asks the accounts server who is signed in, and shows the account parts (the organization, the
// person, their settings). With sign-up open, every browser does: anyone can make an account. With sign-up closed
// (NEXT_PUBLIC_SIGNUP, fixed at build time), only one that has opened a sign-in, welcome or setup page, or been signed in, here.
// Any other is shown the plain wall with a "Sign in" link (lib/use-me.ts), and asks the server nothing until it is used.
// Stored in this browser only (TRUST.md); it holds "1", nothing about the person. A wrong value shows or hides a menu,
// never grants anything.
import { useEffect, useSyncExternalStore } from "react";

const KEY = "statuswire:used-sign-in";
const signUpOpen = process.env.NEXT_PUBLIC_SIGNUP === "open";

export const readHint = () => {
  try {
    return signUpOpen || localStorage.getItem(KEY) === "1";
  } catch {
    return signUpOpen;
  }
};

// Whether anyone can be signed in here at all, sign-up open or not: every way in goes through a page that sets this. The
// walls wait for /api/me only then, so for everyone else the wall shows at once (lib/walls.ts). lib/walls.ts is in every
// build, and the mode is checked here so that an Open one leaves out the key as well.
export const usedSignIn = () => {
  try {
    return process.env.NEXT_PUBLIC_MODE === "accounts" && localStorage.getItem(KEY) === "1";
  } catch {
    return false;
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

// The server said this page is signed out: hide the account parts here. Not written to storage, where every tab reads it:
// a wall left open in another tab would undo the hint while someone signs in, and they would land on a wall that says
// "Sign in" and never asks.
let signedOut = false;
export function saidSignedOut() {
  signedOut = true;
  dispatchEvent(new Event(KEY));
}

// Another tab signed out, or deleted the account. With sign-up open the hint does not change here then, and a tab that
// slept through it, and through the next person's sign-in, finds the hint as it was: what happened is what tells.
export const onSignedOutElsewhere = (f: () => void) => addEventListener("storage", (e) => e.key === KEY && e.newValue === null && f());

export const subscribeHint = (f: () => void) => {
  addEventListener("storage", f);
  addEventListener(KEY, f);
  return () => {
    removeEventListener("storage", f);
    removeEventListener(KEY, f);
  };
};

// The page's first HTML is the same for everyone, so it starts without the account parts unless sign-up is open.
export const useAccountHint = () => useSyncExternalStore(subscribeHint, () => signUpOpen || (readHint() && !signedOut), () => signUpOpen);

// On the sign-in, welcome and setup pages (app/(accounts)/layout.accounts.tsx): whoever opens one is signing in
// here, so the wall asks /api/me from then on, until they sign out or delete their data.
export function KeepAccountHint() {
  useEffect(() => hintAccount(true), []);
  return null;
}
