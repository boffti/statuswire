"use client";

// Cloudflare's check that a person is asking, on installs that set a Turnstile key. Its script is loaded only when the
// box is drawn. Each answer works for one request, so whoever uses it draws a new box for the next one.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { T } from "@/lib/accounts-text";

type Options = { sitekey: string; callback: (answer: string) => void; "expired-callback": () => void; "error-callback": () => boolean };
type Api = { render: (el: HTMLElement, o: Options) => string; remove: (id: string) => void };
const loaded = () => (window as unknown as { turnstile?: Api }).turnstile;

// onAnswer: null when the answer it gave has run out. Give it a function that stays the same between draws.
export function Turnstile({ siteKey, onAnswer }: { siteKey: string; onAnswer: (answer: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let id: string | undefined;
    let gone = false;
    // The script was blocked, or the box reported an error. The box tries again by itself every few seconds (Cloudflare's
    // default), so it stays, and an answer after all takes the message away. true: handled, so nothing for the console.
    const fail = () => {
      if (gone) return true;
      setFailed(true);
      onAnswer(null);
      return true;
    };
    const draw = () => {
      if (gone) return;
      if (!loaded()) return void fail();
      const callback = (answer: string) => {
        setFailed(false);
        onAnswer(answer);
      };
      id = loaded()!.render(el, { sitekey: siteKey, callback, "expired-callback": () => onAnswer(null), "error-callback": fail });
    };
    if (loaded()) draw();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = draw;
      s.onerror = fail;
      document.head.append(s);
    }
    return () => {
      gone = true;
      if (id) loaded()?.remove(id);
    };
  }, [siteKey, onAnswer, round]);
  return (
    <div className="flex flex-col items-start gap-3">
      <div ref={box} className={failed ? "empty:hidden" : "min-h-[65px]"} />
      {failed && (
        <>
          <p role="alert" className="text-sm text-destructive-foreground">{T.robotFailed}</p>
          <Button
            variant="outline"
            onClick={() => {
              setFailed(false);
              setRound((n) => n + 1);
            }}
          >
            {T.settings.tryAgain}
          </Button>
        </>
      )}
    </div>
  );
}
