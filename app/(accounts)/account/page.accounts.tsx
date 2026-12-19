"use client";

// The signed-in person: their profile, signing out here or everywhere, and deleting their data.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "@/components/ui/preview-card";
import { Spinner } from "@/components/ui/spinner";
import { api, type Me } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

const A = T.account;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right">{children}</span>
    </div>
  );
}

export default function Account() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "error" | "info" | "success"; text: string; relink?: boolean } | null>(null);

  useEffect(() => {
    api<Me>("/api/me").then((r) => {
      setMe(r.ok ? r.data : null);
      if (r.ok) setName(r.data.user.name);
    });
  }, []);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy("name");
    const r = await api("/api/auth/update-user", { name: name.trim() });
    setBusy(null);
    if (!r.ok) return setNote({ kind: "error", text: A.failed });
    setMe((m) => m && { ...m, user: { ...m.user, name: name.trim() } });
  }

  async function signOut(everywhere: boolean) {
    setBusy(everywhere ? "everywhere" : "out");
    const r = await api(everywhere ? "/api/auth/revoke-sessions" : "/api/auth/sign-out", {});
    // Revoking every session leaves this one's cookie behind; sign-out clears it.
    if (everywhere && r.ok) await api("/api/auth/sign-out", {});
    if (r.ok) return void location.assign(everywhere ? "/sign-in" : "/");
    setBusy(null);
    setNote({ kind: "error", text: A.failed });
  }

  async function remove() {
    setBusy("delete");
    const r = await api("/api/account/delete", {});
    setBusy(null);
    if (r.ok) {
      setMe(null);
      return setNote({ kind: "success", text: A.deleted });
    }
    if (r.data.error === "sign_in_again") return setNote({ kind: "info", text: A.deleteFresh, relink: true });
    if (r.data.error === "owner_of_shared_organization") return setNote({ kind: "error", text: A.deleteOwner });
    setNote({ kind: "error", text: A.failed });
  }

  async function relink() {
    if (!me) return;
    setBusy("relink");
    // The server's own route for this, which needs no Turnstile answer: the session shows a person is signed in.
    const r = await api("/api/account/fresh-link", {});
    setBusy(null);
    setNote(r.ok ? { kind: "success", text: A.deleteSent } : { kind: "error", text: r.status === 429 ? T.signIn.tooMany : A.failed });
  }

  const banner = note && (
    <Alert variant={note.kind}>
      <AlertDescription>{note.text}</AlertDescription>
      {note.relink && (
        <AlertAction>
          <Button size="sm" variant="outline" loading={busy === "relink"} onClick={relink}>
            {A.deleteSendLink}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );

  if (me === undefined)
    return (
      <div className="flex justify-center py-10 text-muted-foreground" aria-label={A.loading}>
        <Spinner />
      </div>
    );

  if (me === null)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{A.title}</CardTitle>
          <CardDescription>{A.signedOut}</CardDescription>
        </CardHeader>
        <CardPanel className="flex flex-col gap-4">
          {banner}
          <Button render={<Link href="/sign-in?next=%2Faccount" />}>{A.signIn}</Button>
        </CardPanel>
      </Card>
    );

  return (
    <div className="flex flex-col gap-4">
      {banner}
      <Card>
        <CardHeader>
          <CardTitle>{A.title}</CardTitle>
        </CardHeader>
        <CardPanel className="flex flex-col gap-4">
          <Form onSubmit={saveName} className="flex items-end gap-2">
            <Field className="flex-1">
              <FieldLabel>{A.name}</FieldLabel>
              <Input name="name" autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Button type="submit" variant="outline" loading={busy === "name"} disabled={name.trim() === me.user.name}>
              {A.save}
            </Button>
          </Form>
          <div className="divide-y">
            <Row label={A.email}>{me.user.email}</Row>
            {me.organization && <Row label={A.organization}>{me.organization.name}</Row>}
            {me.organization && <Row label={A.role}>{A.roles[me.organization.role] ?? me.organization.role}</Row>}
            {me.user.instanceAdmin && (
              <Row label={A.instanceAdmin}>
                <PreviewCard>
                  <PreviewCardTrigger className="cursor-default underline decoration-dotted underline-offset-4" render={<span tabIndex={0} />}>
                    {A.yes}
                  </PreviewCardTrigger>
                  <PreviewCardPopup align="end">{A.instanceAdminHint}</PreviewCardPopup>
                </PreviewCard>
              </Row>
            )}
          </div>
        </CardPanel>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{A.sessions}</CardTitle>
          <CardDescription>{A.signOutEverywhereHint}</CardDescription>
        </CardHeader>
        <CardPanel className="flex flex-wrap gap-2">
          <Button variant="outline" loading={busy === "out"} disabled={!!busy} onClick={() => signOut(false)}>
            {A.signOut}
          </Button>
          <Button variant="outline" loading={busy === "everywhere"} disabled={!!busy} onClick={() => signOut(true)}>
            {A.signOutEverywhere}
          </Button>
        </CardPanel>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{A.deleteTitle}</CardTitle>
          <CardDescription>{A.deleteHint}</CardDescription>
        </CardHeader>
        <CardPanel>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="destructive-outline" disabled={!!busy} />}>{A.deleteButton}</AlertDialogTrigger>
            <AlertDialogPopup>
              <AlertDialogHeader>
                <AlertDialogTitle>{A.deleteConfirmTitle}</AlertDialogTitle>
                <AlertDialogDescription>{A.deleteConfirm}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogClose render={<Button variant="ghost" />}>{A.deleteCancel}</AlertDialogClose>
                <AlertDialogClose render={<Button variant="destructive" onClick={remove} />}>{A.deleteGo}</AlertDialogClose>
              </AlertDialogFooter>
            </AlertDialogPopup>
          </AlertDialog>
        </CardPanel>
      </Card>
    </div>
  );
}
