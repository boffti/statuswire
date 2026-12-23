"use client";

// Sign in with a code by email, Google or GitHub. No passwords.
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CodeEntry } from "@/components/code-entry";
import { GitHubLogo, GoogleLogo } from "@/components/provider-logos";
import { Turnstile } from "@/components/turnstile";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFrame, CardFrameFooter, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { api, CODE_MS, type CodeStep, keepStep, keptStep, type Me, nextFromUrl, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

type Options = { google: boolean; github: boolean; turnstileSiteKey: string | null; signUp: "open" | "closed" };

// Google's colours for a button of one's own: white or #131314, its border and its text. GitHub's button wears the same,
// since Google asks that no other sign-in button stand out more (developers.google.com/identity/branding-guidelines).
// ponytail: the words are in Geist, where Google asks for Google Sans; one font file for one button is not worth it.
const providerButton =
  "gap-2.5 border-[#747775] bg-white text-sm text-[#1f1f1f] hover:bg-[#f2f2f2] sm:text-sm dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20] data-loading:text-transparent dark:data-loading:text-transparent [&_svg]:mx-0";

// What to show when the server does not answer, or not in time: the email form, whose own error then says so.
const WAIT_MS = 5000;
const emailOnly: Options = { google: false, github: false, turnstileSiteKey: null, signUp: "open" };

const noChange = () => () => {};
function urlError() {
  const e = new URLSearchParams(location.search).get("error");
  return e ? (T.signIn.errors[e.toLowerCase()] ?? T.signIn.errorFallback) : null;
}
// Google or GitHub was tried first, on an account made with a code by email: after the code, the page that connects them.
const notConnected = () => new URLSearchParams(location.search).get("error")?.toLowerCase() === "account_not_linked";

export default function SignIn() {
  const [options, setOptions] = useState<Options | null>(null);
  const [email, setEmail] = useState("");
  // Set once a code is asked for: the card then takes the code.
  const [step, setStep] = useState<CodeStep | null>(null);
  // Came back from it: the address is what they want to change, so it gets the focus.
  const [back, setBack] = useState(false);
  // Errors come back from Google or GitHub as ?error=, and show until the next try.
  const fromUrl = useSyncExternalStore(noChange, urlError, () => null);
  const [tried, setError] = useState<string | null | undefined>(undefined);
  const error = tried === undefined ? fromUrl : tried;
  const [busy, setBusy] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    let known = emailOnly;
    const show = () => {
      setOptions(known);
      const kept = keptStep("sign-in");
      if (!kept) return;
      setEmail((typed) => typed || kept.to);
      setStep(kept.step);
    };
    const late = setTimeout(show, WAIT_MS);
    void (async () => {
      const options = api<Options>("/api/sign-in/options").then((r) => void (r.ok && (known = r.data)));
      const [me] = await Promise.all([api<Me>("/api/me"), options]);
      clearTimeout(late);
      // Signed in already: on to where they were going. An error still shows.
      if (me.ok && !urlError()) return void location.replace(nextFromUrl() ?? "/");
      show();
    })();
    return () => clearTimeout(late);
  }, []);

  // Another way in, for whoever has to wait for a code.
  const providers = [options?.google && "Google", options?.github && "GitHub"].filter(Boolean).join(" or ");

  // An answer from Turnstile, when the install uses it, goes with each email asked for.
  async function ask(to: string, answer?: string | null) {
    const r = await api("/api/sign-in/code", { email: to }, { headers: answer ? { "x-captcha-response": answer } : undefined, giveUpMs: CODE_MS });
    if (r.ok) keepStep("sign-in", { to, at: Date.now() });
    return r;
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy("email");
    setError(null);
    const to = email.trim();
    const r = await ask(to, captcha);
    setBusy(null);
    // Turnstile's answer went with that email: the box is drawn again for a new one.
    setCaptcha(null);
    setAsked((n) => n + 1);
    if (r.ok) return setStep({ to, at: Date.now() });
    setError(said(r, providers && T.signIn.use(providers)));
  }

  // Back to the form, address kept.
  function otherEmail() {
    keepStep("sign-in", null);
    setStep(null);
    setBack(true);
  }

  async function social(provider: "google" | "github") {
    setBusy(provider);
    setError(null);
    // The provider sends the browser back to /api/sign-in/next, which picks the page by the same rule as a code.
    keepStep("sign-in", null);
    const back = nextFromUrl();
    const callbackURL = back ? `/api/sign-in/next?next=${encodeURIComponent(back)}` : "/api/sign-in/next";
    const r = await api<{ url?: string }>("/api/auth/sign-in/social", { provider, callbackURL, errorCallbackURL: "/sign-in" });
    if (r.ok && r.data.url) return void (location.href = r.data.url);
    setBusy(null);
    setError(said(r));
  }

  // Everything on the card shows at once, when the server has said what it offers, so nothing moves under the pointer.
  if (!options)
    return (
      <div className="flex justify-center py-24 text-muted-foreground" role="status" aria-label={T.signIn.loading}>
        <Spinner />
      </div>
    );

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-5 sm:pt-[6vh]">
      <CardFrame className="w-full">
        <Card>
          {step ? (
            <>
              <CardHeader className="max-sm:px-5">
                <CardTitle render={<h1 />} className="text-xl">{T.signIn.sentTitle}</CardTitle>
                <CardDescription id="code-sent-to">
                  {T.signIn.sentBefore} <strong className="font-medium break-all text-foreground">{step.to}</strong> {T.signIn.sentAfter}
                </CardDescription>
                <Button variant="link" className="h-auto justify-self-start px-0 underline sm:h-auto" onClick={otherEmail}>
                  {T.signIn.otherEmail}
                </Button>
              </CardHeader>
              <CardPanel className="max-sm:px-5">
                <CodeEntry
                  since={step.at}
                  describedBy="code-sent-to"
                  siteKey={options.turnstileSiteKey}
                  instead={providers && T.signIn.goBackAndUse(providers)}
                  next={nextFromUrl() ?? (notConnected() ? "/account" : undefined)}
                  resend={(answer) => ask(step.to, answer)}
                  onDone={(next) => {
                    keepStep("sign-in", null);
                    location.assign(next);
                  }}
                />
              </CardPanel>
            </>
          ) : (
            <>
              <CardHeader className="max-sm:px-5">
                <CardTitle render={<h1 />} className="text-xl">{T.signIn.title}</CardTitle>
                <CardDescription>{T.signIn.lead}</CardDescription>
              </CardHeader>
              {/* Narrower sides on a phone: Turnstile's box needs 300px. */}
              <CardPanel className="flex flex-col gap-5 max-sm:px-5">
                {error && (
                  <Alert variant="error">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                {/* One press, and no trip to the inbox: first, for whoever signed in that way before. */}
                {(options.google || options.github) && (
                  <>
                    <div className="flex flex-col gap-2.5">
                      {options.google && (
                        <Button variant="outline" size="xl" className={providerButton} loading={busy === "google"} disabled={!!busy} onClick={() => social("google")}>
                          <GoogleLogo />
                          {T.signIn.google}
                        </Button>
                      )}
                      {options.github && (
                        <Button variant="outline" size="xl" className={providerButton} loading={busy === "github"} disabled={!!busy} onClick={() => social("github")}>
                          <GitHubLogo />
                          {T.signIn.github}
                        </Button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <Separator className="flex-1" />
                      {T.signIn.or}
                      <Separator className="flex-1" />
                    </div>
                  </>
                )}
                <Form onSubmit={sendCode} className="flex flex-col gap-4">
                  <Field>
                    <FieldLabel>{T.signIn.email}</FieldLabel>
                    <Input size="lg" type="email" name="email" autoComplete="email" autoFocus={back} required value={email} onChange={(e) => setEmail(e.target.value)} />
                  </Field>
                  {options.turnstileSiteKey && <Turnstile key={asked} siteKey={options.turnstileSiteKey} onAnswer={setCaptcha} />}
                  <Button type="submit" size="xl" className="text-sm sm:text-sm" loading={busy === "email"} disabled={!!busy || (!!options.turnstileSiteKey && !captcha)}>
                    {T.signIn.send}
                  </Button>
                </Form>
              </CardPanel>
            </>
          )}
        </Card>
        {options.signUp === "closed" && (
          <CardFrameFooter className="text-sm text-muted-foreground max-sm:px-5">
            <span className="font-medium text-foreground">{T.signIn.closedTitle}</span> {T.signIn.closed}
          </CardFrameFooter>
        )}
      </CardFrame>
      <Button variant="ghost" size="sm" className="text-muted-foreground" render={<Link href="/" />}>
        <ArrowLeftIcon strokeWidth={1.5} />
        {T.backToWall}
      </Button>
    </div>
  );
}
