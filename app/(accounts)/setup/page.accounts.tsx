"use client";

// Claim a new install: the setup code from the server log, and the address of the first instance admin.
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

export default function Setup() {
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await api("/api/setup", { code: code.trim(), email: email.trim() });
    setBusy(false);
    const text = r.ok ? T.setup.sent : r.status === 409 ? (r.data.error === "account_exists" ? T.setup.taken : T.setup.done) : r.status === 429 ? T.setup.tooMany : T.setup.wrong;
    setResult({ ok: r.ok, text });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{T.setup.title}</CardTitle>
        <CardDescription>{T.setup.lead}</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {result && (
          <Alert variant={result.ok ? "success" : "error"}>
            <AlertDescription>{result.text}</AlertDescription>
          </Alert>
        )}
        {!result?.ok && (
          <Form onSubmit={submit} className="flex flex-col gap-4">
            <Field>
              <FieldLabel>{T.setup.code}</FieldLabel>
              <Input name="code" autoComplete="off" spellCheck={false} required value={code} onChange={(e) => setCode(e.target.value)} className="font-mono" />
            </Field>
            <Field>
              <FieldLabel>{T.setup.email}</FieldLabel>
              <Input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Button type="submit" loading={busy}>
              {T.setup.go}
            </Button>
          </Form>
        )}
      </CardPanel>
    </Card>
  );
}
