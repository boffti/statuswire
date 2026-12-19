"use client";

// Sign in with an email link, Google or GitHub. No passwords.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { api, keepReturnTo, nextFromUrl } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

type Options = { google: boolean; github: boolean; turnstileSiteKey: string | null; signUp: "open" | "closed" };
type Turnstile = { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => string; reset: (id?: string) => void };

const noChange = () => () => {};
function urlError() {
  const e = new URLSearchParams(location.search).get("error");
  return e ? (T.signIn.errors[e.toLowerCase()] ?? T.signIn.errorFallback) : null;
}

export default function SignIn() {
  const [options, setOptions] = useState<Options | null>(null);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Errors come back from Google, GitHub or the link page as ?error=, and show until the next try.
  const fromUrl = useSyncExternalStore(noChange, urlError, () => null);
  const [tried, setError] = useState<string | null | undefined>(undefined);
  const error = tried === undefined ? fromUrl : tried;
  const [busy, setBusy] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Options>("/api/sign-in/options").then((r) => r.ok && setOptions(r.data));
  }, []);

  // Turnstile, only when the install has a key: Cloudflare's script draws the check, and its token goes with the email.
  useEffect(() => {
    const key = options?.turnstileSiteKey;
    if (!key || !box.current) return;
    const el = box.current;
    const draw = () => (window as unknown as { turnstile: Turnstile }).turnstile.render(el, { sitekey: key, callback: setCaptcha, "expired-callback": () => setCaptcha(null) });
    if ((window as unknown as { turnstile?: Turnstile }).turnstile) return void draw();
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => draw();
    document.head.append(s);
  }, [options?.turnstileSiteKey]);

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy("email");
    setError(null);
    // The emailed link opens in a new tab; this lets it come back to the page that sent the person here.
    keepReturnTo(nextFromUrl());
    const res = await fetch("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", ...(captcha && { "x-captcha-response": captcha }) },
      body: JSON.stringify({ email: email.trim() }),
    }).catch(() => null);
    setBusy(null);
    if (res?.ok) return setSentTo(email.trim());
    setError(res?.status === 429 ? T.signIn.tooMany : T.signIn.failed);
  }

  async function social(provider: "google" | "github") {
    setBusy(provider);
    setError(null);
    // The provider sends the browser back to /api/sign-in/next, which picks the page by the same rule as an email link.
    const back = nextFromUrl();
    const callbackURL = back ? `/api/sign-in/next?next=${encodeURIComponent(back)}` : "/api/sign-in/next";
    const r = await api<{ url?: string }>("/api/auth/sign-in/social", { provider, callbackURL, errorCallbackURL: "/sign-in" });
    if (r.ok && r.data.url) return void (location.href = r.data.url);
    setBusy(null);
    setError(r.status === 429 ? T.signIn.tooMany : T.signIn.failed);
  }

  if (sentTo)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{T.signIn.sentTitle}</CardTitle>
          <CardDescription>{T.signIn.sent(sentTo)}</CardDescription>
        </CardHeader>
        <CardPanel>
          <Button variant="outline" onClick={() => setSentTo(null)}>
            {T.signIn.again}
          </Button>
        </CardPanel>
      </Card>
    );

  const social_ = options && (options.google || options.github);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{T.signIn.title}</CardTitle>
        <CardDescription>{T.signIn.lead}</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {options?.signUp === "closed" && (
          <p className="text-sm text-muted-foreground">{T.signIn.closed}</p>
        )}
        <Form onSubmit={sendLink} className="flex flex-col gap-4">
          <Field>
            <FieldLabel>{T.signIn.email}</FieldLabel>
            <Input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {options?.turnstileSiteKey && <div ref={box} />}
          <Button type="submit" loading={busy === "email"} disabled={!!busy || (!!options?.turnstileSiteKey && !captcha)}>
            {T.signIn.send}
          </Button>
        </Form>
        {social_ && (
          <>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <Separator className="flex-1" />
              {T.signIn.or}
              <Separator className="flex-1" />
            </div>
            <div className="flex flex-col gap-2">
              {options.google && (
                <Button variant="outline" loading={busy === "google"} disabled={!!busy} onClick={() => social("google")}>
                  {T.signIn.google}
                </Button>
              )}
              {options.github && (
                <Button variant="outline" loading={busy === "github"} disabled={!!busy} onClick={() => social("github")}>
                  {T.signIn.github}
                </Button>
              )}
            </div>
          </>
        )}
      </CardPanel>
    </Card>
  );
}
