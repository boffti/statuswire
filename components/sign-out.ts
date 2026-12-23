"use client";

// "Sign out" in the sidebar's and the header's account menus.
import { toastManager } from "@/components/ui/toast";
import { hintAccount } from "@/lib/account-hint";
import { api, said } from "@/lib/accounts-api";

export async function signOut() {
  const r = await api("/api/auth/sign-out", {});
  // Refused, or no answer: they are still signed in, so say so rather than show them as signed out.
  if (!r.ok) return void toastManager.add({ title: said(r), type: "error" });
  hintAccount(false);
  location.reload();
}
