"use client";

// Typing in the code from a sign-in email: on the sign-in page, on the setup page, and in Settings when a step needs a
// new sign-in. The code works only in the browser that asked for it, so all of it happens in this tab.
import { type ComponentProps, useCallback, useEffect, useRef, useState } from "react";
import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Form } from "@/components/ui/form";
import { OTPField, OTPFieldInput, OTPFieldSeparator } from "@/components/ui/otp-field";
import { type Answer, api, CODE_MS, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";

const C = T.code;
const LENGTH = 6;
// Between two emails: long enough for the first one to arrive.
const WAIT_MS = 30_000;
const waitLeft = (since: number) => Math.max(0, Math.ceil((since + WAIT_MS - Date.now()) / 1000));

type Props = {
  // When the last code was asked for.
  since: number;
  // The page to go on to, if there is one. The server checks it, and onDone gets where to go.
  next?: string;
  onDone: (next: string) => void;
  // Asks for another code. Nothing back means this step is over: the page went back to its form.
  resend: (captcha?: string) => Promise<Answer | void>;
  // With a key, asking again needs Turnstile's answer too.
  siteKey?: string | null;
  // Another way in, said when they have to wait for a code.
  instead?: string;
  // The id of the words that say where the code went, read out with the boxes.
  describedBy: string;
};

export function CodeEntry({ since: asked, next, onDone, resend, siteKey, instead, describedBy }: Props) {
  const [since, setSince] = useState(asked);
  const [code, setCode] = useState("");
  // wrong: about the code itself, and not about reaching the server.
  const [error, setError] = useState<{ text: string; wrong: boolean } | null>(null);
  // This code can never work now, right or not: only a new one can.
  const [dead, setDead] = useState(false);
  // Nor any other code: the account is blocked, say. Then no new one is offered.
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<"check" | "send" | null>(null);
  const [robot, setRobot] = useState(false);
  const [sentAgain, setSentAgain] = useState(false);
  const checking = useRef(false);
  const boxes = useRef<HTMLDivElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLDivElement>(null);

  // To the first box on arriving, after a wrong code and after a new one; to "Send a new code" when only that helps, and to
  // the message when nothing does.
  // A new object each time, so that the same place twice in a row still moves the focus.
  const [focus, setFocus] = useState<{ on: "boxes" | "again" | "message" }>({ on: "boxes" });
  useEffect(() => {
    ({ boxes: boxes.current?.querySelector("input"), again: again.current, message: message.current })[focus.on]?.focus();
  }, [focus]);

  async function check(value: string) {
    if (checking.current) return; // the sixth digit and a press of Continue, at once
    checking.current = true;
    setBusy("check");
    const r = await api<{ next?: string; triesLeft?: number }>("/api/sign-in/code/check", { code: value, next }, { giveUpMs: CODE_MS });
    if (r.ok) return onDone(r.data.next ?? "/");
    checking.current = false;
    setBusy(null);
    setSentAgain(false);
    // Not about the code: it stays in the boxes, to try again with Continue.
    if (r.status !== 400) return setError({ text: said(r, instead), wrong: false });
    setCode("");
    if (r.data.error === "wrong_code") {
      setFocus({ on: "boxes" });
      return setError({ text: C.wrong(r.data.triesLeft ?? 1), wrong: true });
    }
    const refused = T.signIn.errors[r.data.error ?? ""];
    setDead(true);
    setOver(!!refused);
    setFocus({ on: refused ? "message" : "again" });
    setError({ text: refused ?? C.errors[r.data.error ?? ""] ?? T.signIn.errorFallback, wrong: true });
  }

  const send = async (captcha?: string) => {
    setRobot(false);
    setBusy("send");
    const r = await resend(captcha);
    if (!r) return;
    setBusy(null);
    if (!r.ok) return setError({ text: said(r, instead), wrong: false });
    setDead(false);
    setError(null);
    setCode("");
    setSentAgain(true);
    setSince(Date.now());
    setFocus({ on: "boxes" });
  };
  // The same function for as long as the box shows, so that drawing this again does not draw the box again.
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  const onRobotAnswer = useCallback((answer: string | null) => void (answer && latest.current(answer)), []);

  return (
    <div className="flex w-full max-w-84 flex-col gap-5">
      <Form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === LENGTH) void check(code);
        }}
      >
        <Field invalid={!!error?.wrong} className="gap-2.5">
          <FieldLabel>{C.label}</FieldLabel>
          <OTPField
            ref={boxes}
            length={LENGTH}
            value={code}
            onValueChange={(value) => {
              setCode(value);
              setError(null);
            }}
            onValueComplete={(value) => void check(value)}
            readOnly={busy === "check"}
            disabled={dead}
            aria-describedby={describedBy}
            className="w-full gap-1.5 sm:gap-2"
          >
            {Array.from({ length: LENGTH }, (_, i) => [
              i === LENGTH / 2 && <OTPFieldSeparator key="middle" className="shrink-0 data-[orientation=horizontal]:w-2" />,
              <OTPFieldInput key={i} aria-label={i ? C.digit(i + 1) : undefined} className="h-12 w-full flex-1 font-mono text-xl sm:h-12 sm:w-full sm:text-xl" />,
            ])}
          </OTPField>
          {error && (
            <FieldError ref={message} tabIndex={-1} match role="alert" className="text-sm outline-none">
              {error.text}
            </FieldError>
          )}
        </Field>
        {!dead && (
          <Button type="submit" size="lg" loading={busy === "check"} disabled={code.length < LENGTH || !!busy}>
            {C.go}
          </Button>
        )}
      </Form>
      <p role="status" className={dead ? "sr-only" : "text-sm text-muted-foreground"}>
        {dead ? null : sentAgain ? C.sentAgain : C.hint}
      </p>
      {robot && siteKey && <Turnstile siteKey={siteKey} onAnswer={onRobotAnswer} />}
      {!over && <SendAgain key={dead ? 0 : since} ref={again} since={dead ? 0 : since} first={dead} loading={busy === "send"} disabled={!!busy || robot} onClick={() => (siteKey ? setRobot(true) : void send())} />}
    </div>
  );
}

// Counts down to when it can be pressed.
function SendAgain({ since, first, disabled, ...props }: { since: number; first: boolean } & Omit<ComponentProps<typeof Button>, "variant">) {
  const [wait, setWait] = useState(() => waitLeft(since));
  useEffect(() => {
    const t = setInterval(() => setWait(waitLeft(since)), 1000);
    return () => clearInterval(t);
  }, [since]);
  return (
    <Button variant={first ? "default" : "outline"} className="self-start tabular-nums" disabled={disabled || wait > 0} {...props}>
      {wait ? C.againIn(wait) : C.again}
    </Button>
  );
}
