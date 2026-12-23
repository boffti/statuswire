"use client";

// Where the emailed invitation lands (/invitation#token=). The secret is after #, so it reaches no server log. It is
// taken out of the address bar at once and kept only in this page's memory: it says what the invitation is for, and
// never joins anyone. Joining takes a sign-in with the invited address and a press of the button. What stays in the
// address is the invitation's id, which is no secret: it brings someone back here after signing in, and shows nothing to
// anyone but the person invited.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { type Answer, api, type Invitation, type Me, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

const I = T.invitation;
type Shown =
  | { kind: "invitation"; invitation: Invitation; me: Me | null }
  | { kind: "missing"; me: Me | null }
  | { kind: "over"; me: Me | null }
  | { kind: "joined"; organization: string }
  | { kind: "declined" }
  | { kind: "problem"; problem: Answer };

const signInPage = () => `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`;

export function InvitationPage() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState<"join" | "decline" | "switch" | null>(null);
  const [refused, setRefused] = useState<Answer | null>(null);
  const secret = useRef<string | null>(null);

  const load = useCallback(async () => {
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    if (token) {
      secret.current = token;
      history.replaceState(null, "", location.pathname);
    }
    setShown(null);
    setRefused(null);
    setShown(await find(secret.current));
  }, []);

  useEffect(() => {
    void (async () => load())();
    // Another invitation's link opened in this tab changes only the part after #, which loads nothing by itself.
    const again = () => void (location.hash && load());
    addEventListener("hashchange", again);
    return () => removeEventListener("hashchange", again);
  }, [load]);

  async function answer(i: Invitation, how: "join" | "decline") {
    setBusy(how);
    setRefused(null);
    const r = await api<{ organizationId: string }>(`/api/invitations/${encodeURIComponent(i.id)}/${how === "join" ? "accept" : "decline"}`, {});
    // Joined, but not opened: the sidebar can still switch to it, so that is not worth an error here.
    if (r.ok && how === "join") await api(`/api/organizations/${encodeURIComponent(r.data.organizationId)}/open`, {});
    setBusy(null);
    if (r.ok) return setShown(how === "join" ? { kind: "joined", organization: i.organization } : { kind: "declined" });
    if (r.data.error === "not_found") return setShown({ kind: "over", me: null });
    setRefused(r);
  }

  async function signOut() {
    setBusy("switch");
    const r = await api("/api/auth/sign-out", {});
    if (r.ok) return void location.assign(signInPage());
    setBusy(null);
    setRefused(r);
  }

  const wall = <Button variant="outline" render={<Link href="/" />}>{T.backToWall}</Button>;
  if (!shown)
    return (
      <div className="flex justify-center py-10 text-muted-foreground" role="status" aria-label={T.loading}>
        <Spinner />
      </div>
    );
  if (shown.kind === "problem")
    return (
      <Panel title={T.settings.unreachableTitle} text={said(shown.problem)}>
        <Button variant="outline" onClick={load}>{T.settings.tryAgain}</Button>
      </Panel>
    );
  if (shown.kind === "joined")
    return (
      <Panel title={I.joinedTitle(shown.organization)} text={I.joinedText(shown.organization)}>
        <Button render={<Link href="/" />}>{T.backToWall}</Button>
        <Button variant="outline" render={<a href="/settings/members" />}>{I.people}</Button>
      </Panel>
    );
  if (shown.kind === "declined") return <Panel title={I.declined} text={I.declinedText}>{wall}</Panel>;
  if (shown.kind === "over") return <Panel title={I.overTitle} text={shown.me ? I.notYours(shown.me.user.email) : I.over}>{wall}</Panel>;
  if (shown.kind === "missing")
    return (
      <Panel title={I.missingTitle} text={shown.me ? I.missing : I.missingSignedOut}>
        {!shown.me && <Button render={<a href={signInPage()} />}>{T.settings.signIn}</Button>}
        {wall}
      </Panel>
    );

  const { invitation: i, me } = shown;
  const theirs = me && me.user.email.toLowerCase() === i.email.toLowerCase();
  return (
    <Panel title={I.title(i.organization)} text={I.lead(i.from, T.roles[i.role] ?? i.role)}>
      <p className="text-sm">
        {I.sentTo} <strong className="font-medium break-all">{i.email}</strong>
      </p>
      {refused && (
        <Alert variant="error">
          <AlertDescription>{said(refused)}</AlertDescription>
        </Alert>
      )}
      {!me ? (
        <>
          <p className="text-sm text-muted-foreground">{I.signedOut(i.email)}</p>
          <Button render={<a href={signInPage()} />}>{I.signIn}</Button>
        </>
      ) : theirs ? (
        <>
          <p className="text-sm text-muted-foreground">{I.asYou(me.user.email)}</p>
          <div className="flex gap-2">
            <Button className="flex-1" loading={busy === "join"} disabled={!!busy} onClick={() => answer(i, "join")}>{I.join}</Button>
            <Button className="flex-1" variant="outline" loading={busy === "decline"} disabled={!!busy} onClick={() => answer(i, "decline")}>{I.decline}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm break-words text-muted-foreground">{I.someoneElse(me.user.email, i.email)}</p>
          <Button variant="outline" loading={busy === "switch"} onClick={signOut}>{I.switch}</Button>
        </>
      )}
    </Panel>
  );
}

const Panel = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <Card>
    <CardHeader>
      <CardTitle render={<h1 />} className="leading-snug break-words">{title}</CardTitle>
      <CardDescription className="break-words">{text}</CardDescription>
    </CardHeader>
    <CardPanel className="flex flex-col gap-4">{children}</CardPanel>
  </Card>
);

// The invitation the secret is for; without one (back from signing in, or a reload), the one with the id in the address,
// among those sent to the signed-in person. With neither, the server is asked nothing.
async function find(secret: string | null): Promise<Shown> {
  const id = new URLSearchParams(location.search).get("id");
  if (!secret && !id) return { kind: "missing", me: null };
  const who = await api<Me>("/api/me");
  if (!who.ok && who.status !== 401) return { kind: "problem", problem: who };
  const me = who.ok ? who.data : null;
  if (secret) {
    const r = await api<Invitation>("/api/invitations/look", { token: secret });
    if (!r.ok) return r.status === 404 ? { kind: "over", me: null } : { kind: "problem", problem: r };
    history.replaceState(null, "", `${location.pathname}?id=${encodeURIComponent(r.data.id)}`);
    return { kind: "invitation", invitation: r.data, me };
  }
  if (!me) return { kind: "missing", me };
  const mine = await api<{ invitations: Invitation[] }>("/api/invitations");
  if (!mine.ok) return { kind: "problem", problem: mine };
  const invitation = mine.data.invitations.find((i) => i.id === id);
  return invitation ? { kind: "invitation", invitation, me } : { kind: "over", me };
}
