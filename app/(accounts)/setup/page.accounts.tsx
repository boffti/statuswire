"use client";

// Claim a new install: the setup code from the server log, and the address of the first instance admin. Then the code
// from the email, on the same page.
import { useEffect, useState } from "react";
import { CodeEntry } from "@/components/code-entry";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { api, CODE_MS, type CodeStep, keepStep, keptStep, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

export default function Setup() {
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<CodeStep | null>(null);
  const [returned, setReturned] = useState(false);

  // After the page is loaded again while a code is on its way. Read once the page runs in the browser, which has it.
  useEffect(() => {
    const kept = keptStep("setup");
    if (!kept) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEmail(kept.to);
    setStep(kept.step);
  }, []);

  async function ask(to: string) {
    const r = await api("/api/setup", { code: code.trim(), email: to }, { giveUpMs: CODE_MS });
    if (r.ok) keepStep("setup", { to, at: Date.now() });
    return r;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const to = email.trim();
    const r = await ask(to);
    setBusy(false);
    if (r.ok) {
      setError(null);
      return setStep({ to, at: Date.now() });
    }
    setError(r.status === 409 ? (r.data.error === "account_exists" ? T.setup.taken : T.setup.done) : r.status === 403 ? T.setup.wrong : said(r));
  }

  // Back to the form, address kept and with the focus.
  function back() {
    keepStep("setup", null);
    setStep(null);
    setReturned(true);
  }

  if (step)
    return (
      <Card>
        <CardHeader>
          <CardTitle render={<h1 />}>{T.signIn.sentTitle}</CardTitle>
          <CardDescription id="code-sent-to" className="break-words">
            {T.setup.sent(step.to)}
          </CardDescription>
          <Button variant="link" className="h-auto justify-self-start px-0 underline sm:h-auto" onClick={back}>
            {T.signIn.otherEmail}
          </Button>
        </CardHeader>
        <CardPanel>
          <CodeEntry
            since={step.at}
            describedBy="code-sent-to"
            // Asking again needs the setup code, which is not kept: after a reload it has to be typed in again.
            resend={async () => (code ? ask(step.to) : back())}
            onDone={(next) => {
              keepStep("setup", null);
              location.assign(next);
            }}
          />
        </CardPanel>
      </Card>
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{T.setup.title}</CardTitle>
        <CardDescription>{T.setup.lead}</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <FieldLabel>{T.setup.code}</FieldLabel>
            <Input name="code" autoComplete="off" spellCheck={false} required value={code} onChange={(e) => setCode(e.target.value)} className="font-mono" />
          </Field>
          <Field>
            <FieldLabel>{T.setup.email}</FieldLabel>
            <Input type="email" name="email" autoComplete="email" autoFocus={returned} required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy}>
            {T.setup.go}
          </Button>
        </Form>
      </CardPanel>
    </Card>
  );
}
