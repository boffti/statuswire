"use client";

// Sign in with an email link, Google or GitHub. No passwords.
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GitHubLogo, GoogleLogo } from "@/components/provider-logos";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFrame, CardFrameFooter, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { api, keepReturnTo, type Me, nextFromUrl } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

type Options = { google: boolean; github: boolean; turnstileSiteKey: string | null; signUp: "open" | "closed" };
type Turnstile = { render: (el: HTMLElement, o: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => string; reset: (id?: string) => void };

// Google's colours for a button of one's own: white or #131314, its border and its text. GitHub's button wears the same,
// since Google asks that no other sign-in button stand out more (developers.google.com/identity/branding-guidelines).
// ponytail: the words are in Geist, where Google asks for Google Sans; one font file for one button is not worth it.
const providerButton =
  "gap-2.5 border-[#747775] bg-white text-sm text-[#1f1f1f] hover:bg-[#f2f2f2] sm:text-sm dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20] data-loading:text-transparent dark:data-loading:text-transparent [&_svg]:mx-0";

// What to show when the server does not answer: the email form, whose own error then says so.
const emailOnly: Options = { google: false, github: false, turnstileSiteKey: null, signUp: "open" };

const noChange = () => () => {};
function urlError() {
  const e = new URLSearchParams(location.search).get("error");
  return e ? (T.signIn.errors[e.toLowerCase()] ?? T.signIn.errorFallback) : null;
}
// Google or GitHub was tried first, on an account made by email link: after the link, the page that connects them.
const notConnected = () => new URLSearchParams(location.search).get("error")?.toLowerCase() === "account_not_linked";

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
    void (async () => {
      const [me, r] = await Promise.all([api<Me>("/api/me"), api<Options>("/api/sign-in/options")]);
      // Signed in already: on to where they were going. An error still shows.
      if (me.ok && !urlError()) return void location.replace(nextFromUrl() ?? "/");
      setOptions(r.ok ? r.data : emailOnly);
    })();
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
  }, [options?.turnstileSiteKey, sentTo]);

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy("email");
    setError(null);
    // The emailed link opens in a new tab; this lets it come back to the page that sent the person here.
    keepReturnTo(nextFromUrl() ?? (notConnected() ? "/account" : null));
    const res = await fetch("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", ...(captcha && { "x-captcha-response": captcha }) },
      body: JSON.stringify({ email: email.trim() }),
    }).catch(() => null);
    setBusy(null);
    if (res?.ok) return setSentTo(email.trim());
    setError(res?.status === 429 ? T.signIn.tooMany : T.signIn.failed);
  }

  // Back to the form, address kept. Turnstile's answer went with the last email, so the box is drawn again for a new one.
  function again() {
    setCaptcha(null);
    setSentTo(null);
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
          {sentTo ? (
            <>
              <CardHeader className="max-sm:px-5">
                <CardTitle render={<h1 />} className="text-xl">{T.signIn.sentTitle}</CardTitle>
                <CardDescription>
                  {T.signIn.sentBefore} <strong className="font-medium break-all text-foreground">{sentTo}</strong> {T.signIn.sentAfter}
                </CardDescription>
              </CardHeader>
              <CardPanel className="flex flex-col gap-5 max-sm:px-5">
                <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                  <p>{T.signIn.sentLasts}</p>
                  <p>{T.signIn.sentMissing}</p>
                </div>
                <Button variant="outline" size="lg" onClick={again}>
                  {T.signIn.again}
                </Button>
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
                <Form onSubmit={sendLink} className="flex flex-col gap-4">
                  <Field>
                    <FieldLabel>{T.signIn.email}</FieldLabel>
                    <Input size="lg" type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                  </Field>
                  {options.turnstileSiteKey && <div ref={box} className="min-h-[65px]" />}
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
