"use client";

// Shown once, after the first sign-in: the Owner names their personal organization or keeps the name it was given.
// Either choice marks it named on the server, and every later sign-in goes straight to the wall. Anyone else, or an
// organization already named, is sent on without seeing it.
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api, type Me, nextFromUrl, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

const W = T.welcome;
const MAX = 100; // server/limits.ts orgNameMax; the server checks it

export default function Welcome() {
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"go" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Me>("/api/me").then((r) => {
      if (r.status === 401) return void location.replace("/sign-in");
      if (!r.ok) return setError(said(r)); // too many requests, or no answer: they may well be signed in
      const org = r.data.organization;
      if (!org || org.named || !org.role.split(",").includes("owner")) return void location.replace(nextFromUrl() ?? "/");
      setName(org.name);
      setReady(true);
    });
  }, []);

  async function save(body: { name: string } | { skip: true }) {
    setBusy("skip" in body ? "skip" : "go");
    setError(null);
    const r = await api("/api/organization/name", body);
    if (r.ok) return void location.assign(nextFromUrl() ?? "/");
    setBusy(null);
    setError(r.status === 400 ? W.invalid : r.status === 403 ? W.notOwner : W.failed);
  }

  if (!ready && error)
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert variant="error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => location.reload()}>{T.settings.tryAgain}</Button>
      </div>
    );
  if (!ready)
    return (
      <div className="flex justify-center py-10 text-muted-foreground" aria-label={T.loading}>
        <Spinner />
      </div>
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{W.title}</CardTitle>
        <CardDescription>{W.lead}</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            void save({ name: name.trim() });
          }}
          className="flex flex-col gap-4"
        >
          <Field>
            <FieldLabel>{W.name}</FieldLabel>
            <Input name="organization" autoComplete="organization" required maxLength={MAX} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy === "go"} disabled={!!busy || !name.trim()}>
            {W.go}
          </Button>
        </Form>
        <Button variant="ghost" size="sm" className="self-center text-muted-foreground" loading={busy === "skip"} disabled={!!busy} onClick={() => save({ skip: true })}>
          {W.skip}
        </Button>
      </CardPanel>
    </Card>
  );
}
