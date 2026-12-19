"use client";

// Where the emailed link lands. The token is after #, so it never reaches a server log, and it is used only when the
// person presses the button: a mail scanner that opens the link changes nothing. Before the button, the page shows
// which address the link signs in as, so a link someone else forwards cannot quietly sign the reader in to theirs.
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { api, takeReturnTo } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

const onHashChange = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};
const readToken = () => new URLSearchParams(location.hash.slice(1)).get("token");

export default function SignInLink() {
  // undefined while the page is built, before the browser has the address.
  const fromHash = useSyncExternalStore(onHashChange, readToken, () => undefined);
  const [used, setUsed] = useState(false);
  // Kept once pressed: the address no longer has it after that.
  const [pressed, setPressed] = useState<string | null>(null);
  const token = used ? null : (pressed ?? fromHash);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    if (!fromHash) return;
    let live = true;
    void api<{ email?: string }>("/api/sign-in/link/address", { token: fromHash }).then((r) => {
      if (!live) return;
      if (r.ok && r.data.email) return setAddress(r.data.email);
      if (r.status === 400) {
        setUsed(true);
        setError(T.signIn.errors.invalid_token);
      }
    });
    return () => {
      live = false;
    };
  }, [fromHash]);

  async function go() {
    if (!token) return;
    setPressed(token);
    setBusy(true);
    // Out of the address bar and history, so the link cannot be copied from there.
    history.replaceState(null, "", location.pathname);
    // The server checks next again and answers with where to go: the welcome page the first time, else next or the wall.
    const r = await api<{ next?: string }>("/api/sign-in/link", { token, next: takeReturnTo() ?? undefined });
    if (r.ok) return void location.assign(r.data.next ?? "/");
    setBusy(false);
    setUsed(true);
    setError(r.status === 429 ? T.signIn.tooMany : (T.signIn.errors[r.data.error ?? ""] ?? T.signIn.errorFallback));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{T.link.title}</CardTitle>
        <CardDescription>{token === null && !error ? T.link.missing : T.link.lead}</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {token ? (
          <>
            {address && (
              <p className="text-sm">
                {T.link.signsInAs} <strong className="font-medium break-all">{address}</strong>. {T.link.notYours}
              </p>
            )}
            <Button onClick={go} loading={busy}>
              {T.link.go}
            </Button>
            <p className="text-xs text-muted-foreground">{T.link.why}</p>
          </>
        ) : (
          token === null && <Button variant="outline" render={<Link href="/sign-in" />}>{T.link.newLink}</Button>
        )}
      </CardPanel>
    </Card>
  );
}
