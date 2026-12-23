"use client";

// The ways this person can sign in, and the browsers they are signed in on. The server keeps no IP address or browser
// name, so those are told apart by dates only.
import { useState, useSyncExternalStore } from "react";
import { MailIcon } from "lucide-react";
import { ReloadOnBack } from "@/components/reload-on-back";
import { GitHubLogo, GoogleLogo } from "@/components/provider-logos";
import { Confirm, Pending, Problem, Row, Rows, Section, SignInAgain, useAccount } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { hintAccount } from "@/lib/account-hint";
import { type Answer, api, said, type Session, when } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, useAnswer } from "@/lib/answers";

const D = T.devices;
const OPTIONS = "/api/sign-in/options";
const LINKED = "/api/auth/list-accounts";
const SESSIONS = "/api/account/sessions";
type Provider = "google" | "github";
const LOGOS = { google: GoogleLogo, github: GitHubLogo };
const way = (Logo: () => React.ReactNode, words: string) => (
  <span className="flex items-center gap-2.5"><Logo />{words}</span>
);
const Mail = () => <MailIcon aria-hidden strokeWidth={1.5} className="size-5 text-muted-foreground" />;

// A connect that Google or GitHub sent back with an error comes here as ?error= (through /account).
const still = () => () => {};
function urlError() {
  const e = new URLSearchParams(location.search).get("error");
  return e ? (D.linkErrors[e.toLowerCase()] ?? D.linkFailed) : null;
}

export default function Devices() {
  return (
    <>
      <ReloadOnBack />
      <Ways />
      <Signed />
    </>
  );
}

function Ways() {
  const { me } = useAccount();
  const options = useAnswer<Record<Provider, boolean>>(OPTIONS);
  const linked = useAnswer<{ providerId: string }[]>(LINKED);
  const [busy, setBusy] = useState<Provider | null>(null);
  const fromUrl = useSyncExternalStore(still, urlError, () => null);
  const [refused, setRefused] = useState<Answer | null>(null);

  async function connect(provider: Provider) {
    setBusy(provider);
    setRefused(null);
    const r = await api<{ url?: string }>("/api/auth/link-social", { provider });
    if (r.ok && r.data.url) return void location.assign(r.data.url);
    setBusy(null);
    setRefused(r);
  }

  const ready = options.data && linked.data;
  const has = (p: Provider) => !!linked.data?.some((a) => a.providerId === p);
  const shown = ready ? (["google", "github"] as const).filter((p) => options.data?.[p] || has(p)) : [];
  return (
    <Section title={D.ways} hint={D.waysHint(me.user.email)}>
      <div className="space-y-4">
        {refused ? refused.data.error === "sign_in_again" ? <SignInAgain /> : <Problem text={said(refused)} /> : fromUrl && <Problem text={fromUrl} />}
        {!ready ? (
          <Pending known={options.data ? linked : options} path={options.data ? LINKED : OPTIONS} />
        ) : (
          <Rows>
            <Row title={way(Mail, D.emailCode)}>
              <span className="text-xs text-muted-foreground">{D.always}</span>
            </Row>
            {shown.map((p) => (
              <Row key={p} title={way(LOGOS[p], D.providers[p])}>
                {has(p) ? (
                  <>
                    <span className="text-xs text-muted-foreground">{D.connected}</span>
                    <Confirm
                      trigger={<Button size="sm" variant="outline" aria-label={`${D.disconnect} ${D.providers[p]}`}>{D.disconnect}</Button>}
                      title={D.disconnectTitle(D.providers[p])}
                      text={D.disconnectWhat(D.providers[p])}
                      go={D.disconnect}
                      act={() => api(`/api/account/providers/${p}/disconnect`, {})}
                      after={() => ask(LINKED)}
                    />
                  </>
                ) : (
                  <Button size="sm" variant="outline" aria-label={`${D.connect} ${D.providers[p]}`} loading={busy === p} disabled={!!busy} onClick={() => connect(p)}>
                    {D.connect}
                  </Button>
                )}
              </Row>
            ))}
          </Rows>
        )}
      </div>
    </Section>
  );
}

function Signed() {
  const known = useAnswer<{ sessions: Session[] }>(SESSIONS);
  const [refused, setRefused] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const again = () => ask(SESSIONS);

  async function signOut() {
    setBusy(true);
    const r = await api("/api/auth/sign-out", {});
    if (r.ok) {
      hintAccount(false); // back to the plain wall (lib/account-hint.ts)
      return void location.replace("/");
    }
    setBusy(false);
    setRefused(r);
  }

  // This device first, then the newest.
  const sessions = known.data?.sessions.toSorted((a, b) => Number(b.current) - Number(a.current));
  const others = sessions?.filter((s) => !s.current).length ?? 0;
  return (
    <Section title={D.where} hint={D.whereHint}>
      {!sessions ? (
        <Pending known={known} path={SESSIONS} />
      ) : (
        <div className="space-y-4">
          {refused && <Problem text={said(refused)} />}
          <Rows>
            {sessions.map((s) => {
              const since = when(s.signedInAt, true);
              return (
                <Row key={s.id} title={s.current ? D.thisDevice : D.other} note={D.signedIn(since) + (s.current ? "" : `, ${D.lastUsed(when(s.lastUsedAt))}`)}>
                  {s.current ? (
                    <Button size="sm" variant="outline" loading={busy} onClick={signOut}>{D.signOut}</Button>
                  ) : (
                    <Confirm
                      trigger={<Button size="sm" variant="outline" aria-label={`${D.signOut}: ${D.other}, ${D.signedIn(since)}`}>{D.signOut}</Button>}
                      title={D.signOutTitle}
                      text={D.signOutWhat(since)}
                      go={D.signOut}
                      act={() => api(`/api/account/sessions/${encodeURIComponent(s.id)}/sign-out`, {})}
                      after={again}
                    />
                  )}
                </Row>
              );
            })}
          </Rows>
          {others > 0 && (
            <Confirm
              trigger={<Button size="sm" variant="outline">{D.signOutOthers}</Button>}
              title={D.signOutOthersTitle}
              text={D.signOutOthersWhat(others)}
              go={D.signOutOthers}
              act={() => api("/api/auth/revoke-other-sessions", {})}
              after={again}
            />
          )}
        </div>
      )}
    </Section>
  );
}
