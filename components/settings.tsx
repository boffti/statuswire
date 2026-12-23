"use client";

// The frame and the parts the account settings screens share (app/settings/(account)). Built only when MODE is owner or
// accounts (next.config.ts). Owner mode has no organizations, so it shows Profile and Sign-in and devices alone.
import { CircleUserRoundIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { CodeEntry } from "@/components/code-entry";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { type Answer, api, CODE_MS, initials, type Me, type Organization, type Organizations, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, askAll, type Known, ME, ORGANIZATIONS, useAnswer } from "@/lib/answers";
import { signInHref, useMeKnown } from "@/lib/use-me";
import { cn } from "@/lib/utils";

const S = T.settings;
export const hasOrganizations = process.env.NEXT_PUBLIC_MODE === "accounts";
export const done = (title: string) => void toastManager.add({ title, type: "success" });

type Account = { me: Me; organizations: Known<Organizations>; organization: Organization | undefined; onDeleted: () => void };
const AccountContext = createContext<Account | null>(null);
export const useAccount = () => use(AccountContext)!;

// ---------- the frame ----------

export function SettingsFrame({ children }: { children: ReactNode }) {
  const { data: me, problem } = useMeKnown();
  const organizations = useAnswer<Organizations>(hasOrganizations && me ? ORGANIZATIONS : null);
  const [deleted, setDeleted] = useState(false);
  const list = organizations.data?.organizations;

  const body = deleted ? (
    <Notice title={S.goneTitle} text={S.gone} action={<Button variant="outline" size="sm" render={<Link href="/" />}>{T.backToWall}</Button>} />
  ) : me ? (
    <AccountContext value={{ me, organizations, organization: list?.find((o) => o.active), onDeleted: () => setDeleted(true) }}>
      <div className="flex min-h-0 flex-1 gap-10 px-5 py-6 max-md:flex-col max-md:gap-6 sm:px-8 lg:overflow-y-auto">
        <SettingsNav organization={list?.find((o) => o.active)} />
        <div className="min-w-0 max-w-3xl flex-1 space-y-10 pb-8">{children}</div>
      </div>
    </AccountContext>
  ) : me === null ? (
    <Notice title={S.signedOutTitle} text={S.signedOut} action={<SignInLink />} />
  ) : problem ? (
    <div className="p-5 sm:p-8"><Trouble problem={problem} again={() => ask(ME)} /></div>
  ) : (
    <div className="max-w-3xl p-5 sm:p-8"><Loading /></div>
  );
  return (
    <AppShell here="settings" title={S.title}>
      {body}
    </AppShell>
  );
}

// Read when it is drawn, which is in the browser: this shows only once the server has said nobody is signed in.
const SignInLink = () => <Button size="sm" render={<a href={signInHref()} />}>{S.signIn}</Button>;

function SettingsNav({ organization }: { organization: Organization | undefined }) {
  const path = usePathname();
  const group = (title: string, links: [string, string][]) => (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-0.5 max-md:flex-row max-md:flex-wrap">
      <p aria-hidden className="truncate px-2.5 py-1 text-xs text-muted-foreground max-md:w-full max-md:px-0">{title}</p>
      {links.map(([to, label]) => {
        const here = path === `/settings/${to}`;
        return (
          <Button
            key={to}
            variant="ghost"
            size="sm"
            className={cn("justify-start font-normal text-secondary-foreground", here && "bg-accent font-medium text-foreground")}
            render={<Link href={`/settings/${to}`} aria-current={here ? "page" : undefined} />}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
  return (
    <nav aria-label={S.title} className="flex w-44 shrink-0 flex-col gap-5 self-start max-md:w-full max-md:gap-2 md:sticky md:top-0">
      {group(S.you, [["profile", S.profile], ["devices", S.devices], ...(hasOrganizations ? ([["organizations", S.organizations]] as [string, string][]) : [])])}
      {organization && group(organization.name, [["general", S.general], ["members", S.members]])}
    </nav>
  );
}

// ---------- the parts ----------

export function Notice({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleUserRoundIcon strokeWidth={1.5} />
        </EmptyMedia>
        <EmptyTitle className="font-medium text-base">{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

export function Loading() {
  return (
    <div role="status" aria-label={T.loading} className="space-y-4">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-36 w-full rounded-xl" />
    </div>
  );
}

export function Trouble({ problem, again }: { problem: Answer; again: () => void }) {
  return (
    <Alert variant="error">
      <AlertDescription>{said(problem)}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={again}>{S.tryAgain}</Button>
      </AlertAction>
    </Alert>
  );
}

// What a screen shows until it has its list: a skeleton, or why there is none.
export const Pending = ({ known, path }: { known: Known<unknown>; path: string }) => (known.problem ? <Trouble problem={known.problem} again={() => ask(path)} /> : <Loading />);

export function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-medium break-words">{title}</h2>
          {hint && <p className="text-sm break-words text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y rounded-xl border bg-card">{children}</ul>;

// name: whose initials to show. square: an organization. On a phone the controls go under the words.
export function Row({ name, square, title, note, children }: { name?: string; square?: boolean; title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-x-3 gap-y-2.5 px-4 py-3 max-sm:flex-wrap">
      {name !== undefined && <Face name={name} square={square} />}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium break-words">{title}</div>
        {note && <div className="text-xs break-words text-muted-foreground">{note}</div>}
      </div>
      {children && <div className={cn("flex max-w-full shrink-0 items-center gap-2 text-sm", name !== undefined && "max-sm:w-full max-sm:pl-11")}>{children}</div>}
    </li>
  );
}

export const Face = ({ name, square, className }: { name: string; square?: boolean; className?: string }) => (
  <Avatar aria-hidden className={cn("text-xs", square && "rounded-md", className)}>
    <AvatarFallback className={cn(square && "rounded-md")}>{initials(name)}</AvatarFallback>
  </Avatar>
);

// A name that can be changed: the person's own, or an organization's.
export function NameRow({ label, value, face, square, save }: { label: string; value: string; face: string; square?: boolean; save: (name: string) => Promise<Answer> }) {
  const [name, setName] = useState(value);
  // Saved: show the name as the server keeps it (it removes characters that cannot be seen).
  const [kept, setKept] = useState(value);
  if (kept !== value) {
    setKept(value);
    setName(value);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3">
      <Form
        className="flex w-full flex-row items-center gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await save(name.trim());
          setBusy(false);
          setError(r.ok ? null : said(r));
          if (r.ok) done(S.saved);
        }}
      >
        <Face name={face} square={square} className="size-10 text-sm" />
        <Input aria-label={label} aria-invalid={!!error || undefined} name="name" autoComplete={square ? "off" : "name"} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1" />
        <Button type="submit" variant="outline" loading={busy} disabled={!name.trim() || name.trim() === value}>
          {S.save}
        </Button>
      </Form>
      {error && <Problem text={error} />}
    </li>
  );
}

export const Problem = ({ text }: { text: string }) => (
  <Alert variant="error">
    <AlertDescription>{text}</AlertDescription>
  </Alert>
);

// The page showed something that is no longer so: look again behind the message.
export const outdated = (r: Answer) => ["not_found", "changed_meanwhile", "not_allowed"].includes(r.data.error ?? "");

// Asks before something is removed, and stays open with the reason when the server refuses. For what needs a recent
// sign-in, the server's sign_in_again turns the dialog into signing in again, and then back into the question.
export function Confirm({ trigger, title, text, go, keep, act, after }: { trigger: ReactElement; title: string; text: ReactNode; go: string; keep?: string; act: () => Promise<Answer>; after: () => unknown }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Answer | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const stale = refused?.data.error === "sign_in_again";
  const blocked = stale && !signedIn;
  const reset = () => {
    setRefused(null);
    setSignedIn(false);
  };
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) reset();
      }}
    >
      <AlertDialogTrigger render={trigger} />
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle className="leading-snug break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription render={<div />} className="space-y-2 break-words">{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {refused && <div className="px-6 pb-6">{stale ? <SignInAgain onDone={() => setSignedIn(true)} /> : <Problem text={said(refused)} />}</div>}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{blocked ? S.close : (keep ?? S.cancel)}</AlertDialogClose>
          {!blocked && (
            <Button
              variant="destructive"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                reset();
                const r = await act();
                setBusy(false);
                if (!r.ok) {
                  setRefused(r);
                  return void (outdated(r) && askAll());
                }
                setOpen(false);
                after();
              }}
            >
              {go}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

// ---------- signing in again ----------

// In place, so whatever was open stays as it was: a code by email, typed in here. onDone: the step that was refused can
// be tried again. What was refused is not done by itself; the person presses for it once more.
export function SignInAgain({ onDone }: { onDone?: () => void }) {
  const { me } = useAccount();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const says = useRef<HTMLDivElement>(null);
  const lead = useId();
  const send = () => api("/api/account/fresh-code", {}, { giveUpMs: CODE_MS });
  // The boxes are gone, so the focus goes to the words in their place, and not to a button: an Enter pressed after the
  // last digit must not delete anything.
  useEffect(() => {
    if (signedIn) says.current?.focus();
  }, [signedIn]);

  if (signedIn)
    return (
      <Alert ref={says} tabIndex={-1} role="status" variant="success" className="outline-none">
        <AlertDescription>{T.fresh.done}</AlertDescription>
      </Alert>
    );
  if (since)
    return (
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-left">
        <p id={lead} className="text-sm break-words text-muted-foreground">{T.fresh.sent(me.user.email)}</p>
        <CodeEntry
          since={since}
          describedBy={lead}
          resend={send}
          onDone={() => {
            setSignedIn(true);
            onDone?.();
            // The session this one took the place of ends 2 seconds from now (server/accounts.ts), and until then the list
            // of devices would show both.
            setTimeout(askAll, 3000);
          }}
        />
      </div>
    );
  return (
    <Alert variant={answer ? "error" : "info"}>
      <AlertDescription>{answer ? said(answer) : T.fresh.why}</AlertDescription>
      <AlertAction>
        <Button
          size="sm"
          variant="outline"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            const r = await send();
            setBusy(false);
            if (r.ok) setSince(Date.now());
            else setAnswer(r);
          }}
        >
          {T.fresh.send}
        </Button>
      </AlertAction>
    </Alert>
  );
}

// ---------- organizations ----------

export async function openOrganization(id: string): Promise<Answer> {
  const r = await api(`/api/organizations/${encodeURIComponent(id)}/open`, {});
  await ask(ME, ORGANIZATIONS);
  return r;
}

// For the screens about one organization: the one that is open.
export function WithOrganization({ children }: { children: (o: Organization, all: Organization[]) => ReactNode }) {
  const { organizations, organization } = useAccount();
  if (!organizations.data) return <Pending known={organizations} path={ORGANIZATIONS} />;
  if (!organization) return <Notice title={S.noOrganizationTitle} text={S.noOrganization} action={<Button variant="outline" size="sm" render={<Link href="/settings/organizations" />}>{S.organizations}</Button>} />;
  return children(organization, organizations.data.organizations);
}
