"use client";

// The steps after which this browser is not to hold the walls it holds now: signing out, deleting the account, and
// opening, leaving or deleting an organization. Each goes through leaving() in lib/wall-sync.ts, which first sends what is
// not saved yet, and takes no step while something would be lost that the person has not been told of.
import { toastManager } from "@/components/ui/toast";
import { hintAccount } from "@/lib/account-hint";
import { type Answer, api, type Organization, said, UNSAVED } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, ME, ORGANIZATIONS } from "@/lib/answers";
import { leaving, onStatus, signedOut, unsaved } from "@/lib/wall-sync";
import { readCopy } from "@/lib/walls";

// For a step taken from a menu or a plain button. If changes would be lost it is not taken: a message names them, and its
// button (`anyway`) takes it after all. done: what follows once it was taken, or refused by the server.
async function step(anyway: string, f: () => Promise<Answer>, done: (r: Answer) => unknown, accepted?: string): Promise<void> {
  const r = await leaving(f, accepted);
  if (r.data.error !== UNSAVED) return void (await done(r));
  const names = r.data.names as string;
  const close = () => (off(), toastManager.close(asked));
  const go = () => (close(), void step(anyway, f, done, names));
  const asked = toastManager.add({ title: T.walls.leaving(names), description: T.walls.leavingWhat, type: "warning", timeout: 0, actionProps: { children: anyway, onClick: go } });
  // Saved after all, while the question was open: it is no longer true.
  const off = onStatus(() => void (unsaved() || close()));
}

// For a dialog, which stays open with what went wrong: the names are said there, and pressing its button again goes ahead.
// shown: the answer it shows now, so that names count as accepted only while they can be read there, and not once it was
// closed and opened again. one: the organization it is about, which need not be the one whose walls are in this browser;
// the others have none here.
export function leaveFrom(shown: Answer | null, f: () => Promise<Answer>, one?: Organization): Promise<Answer> {
  const here = readCopy()?.org.id;
  if (one && (here ? here !== one.id : !one.active)) return f();
  return leaving(f, shown?.data.error === UNSAVED ? (shown.data.names as string) : undefined);
}

// refused: they are still signed in, so say so rather than show them as signed out.
const complain = (r: Answer): void => void toastManager.add({ title: said(r), type: "error" });
export const signOut = (after: () => void, refused: (r: Answer) => void = complain) =>
  step(
    T.walls.signOutAnyway,
    () => api("/api/auth/sign-out", {}),
    (r) => {
      if (!r.ok) return refused(r);
      const said = signedOut(after);
      hintAccount(false); // back to the plain wall (lib/account-hint.ts)
      if (!said) after();
    },
  );

export const openOrganization = (id: string, done: (r: Answer) => unknown = (r) => r.ok || complain(r)) =>
  step(
    T.walls.openAnyway,
    () => api(`/api/organizations/${encodeURIComponent(id)}/open`, {}),
    async (r) => {
      await ask(ME, ORGANIZATIONS);
      await done(r);
    },
  );
