"use client";

// Every organization this person belongs to, making another, and the invitations sent to their address.
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Confirm, done, Pending, Problem, Row, Rows, Section, useAccount } from "@/components/settings";
import { leaveFrom, openOrganization } from "@/components/sign-out";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { type Answer, api, type Invitation, type Organization, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, ME, ORGANIZATIONS, useAnswer } from "@/lib/answers";

const O = T.organizations;
const INVITATIONS = "/api/invitations";

// The sidebar's "New organization" comes here with ?new=1.
const still = () => () => {};
const askedForNew = () => new URLSearchParams(location.search).has("new");

export default function OrganizationsPage() {
  const { me, organizations } = useAccount();
  const invitations = useAnswer<{ invitations: Invitation[] }>(INVITATIONS);
  const fromUrl = useSyncExternalStore(still, askedForNew, () => false);
  // n gives each opening of the dialog a fresh name field.
  const [making, setMaking] = useState<{ n: number; open?: boolean }>({ n: 0 });
  const [refused, setRefused] = useState<Answer | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const data = organizations.data;

  const answered = (r: Answer) => setRefused(r.ok ? null : r);
  async function open(o: Organization) {
    setBusy(o.id);
    await openOrganization(o.id, answered);
    setBusy(null);
  }
  async function join(i: Invitation) {
    setBusy(i.id);
    const r = await api(`${INVITATIONS}/${encodeURIComponent(i.id)}/accept`, {});
    setBusy(null);
    answered(r);
    if (r.ok) done(O.joined(i.organization));
    await ask(INVITATIONS, ORGANIZATIONS, ME);
  }

  return (
    <>
      <Section
        title={T.settings.organizations}
        hint={O.hint}
        action={data?.canCreate && <Button size="sm" onClick={() => setMaking((x) => ({ n: x.n + 1, open: true }))}>{O.make}</Button>}
      >
        <div className="space-y-4">
          {refused && <Problem text={said(refused)} />}
          {!data ? (
            <Pending known={organizations} path={ORGANIZATIONS} />
          ) : (
            <Rows>
              {data.organizations.map((o) => (
                <Row key={o.id} name={o.name} square title={o.name} note={O.people(o.people)}>
                  <Badge variant="outline">{T.roles[o.role] ?? o.role}</Badge>
                  {o.active ? (
                    <span className="text-xs text-muted-foreground">{O.openNow}</span>
                  ) : (
                    <Button size="sm" variant="outline" aria-label={`${O.open} ${o.name}`} loading={busy === o.id} disabled={!!busy} onClick={() => open(o)}>
                      {O.open}
                    </Button>
                  )}
                  {o.role !== "owner" && data.organizations.length > 1 && <Leave organization={o} />}
                </Row>
              ))}
            </Rows>
          )}
          {data && !data.canCreate && <p className="text-xs text-muted-foreground">{O.makeFull}</p>}
        </div>
      </Section>

      <Section title={O.forYou} hint={O.forYouHint(me.user.email)}>
        {!invitations.data ? (
          <Pending known={invitations} path={INVITATIONS} />
        ) : !invitations.data.invitations.length ? (
          <p className="text-sm text-muted-foreground">{O.forYouNone}</p>
        ) : (
          <Rows>
            {invitations.data.invitations.map((i) => (
              <Row key={i.id} name={i.organization} square title={i.organization} note={O.from(i.from, T.roles[i.role] ?? i.role)}>
                <DeclineInvitation invitation={i} after={() => ask(INVITATIONS)} />
                <Button size="sm" aria-label={`${O.join} ${i.organization}`} loading={busy === i.id} disabled={!!busy} onClick={() => join(i)}>
                  {O.join}
                </Button>
              </Row>
            ))}
          </Rows>
        )}
      </Section>

      {data?.canCreate && <NewOrganization key={making.n} open={making.open ?? fromUrl} onClose={() => setMaking((x) => ({ ...x, open: false }))} />}
    </>
  );
}

function Leave({ organization: o }: { organization: Organization }) {
  const leave = () => api(`/api/organizations/${encodeURIComponent(o.id)}/leave`, {});
  return (
    <Confirm
      trigger={<Button size="sm" variant="outline" aria-label={`${O.leave} ${o.name}`}>{O.leave}</Button>}
      title={O.leaveTitle(o.name)}
      text={O.leaveWhat}
      go={O.leave}
      act={(shown) => leaveFrom(shown, leave, o)}
      after={() => ask(ORGANIZATIONS, ME)}
    />
  );
}

function DeclineInvitation({ invitation: i, after }: { invitation: Invitation; after: () => unknown }) {
  return (
    <Confirm
      trigger={<Button size="sm" variant="outline" aria-label={`${O.decline} ${i.organization}`}>{O.decline}</Button>}
      title={O.declineTitle(i.organization)}
      text={O.declineWhat(i.from)}
      go={O.decline}
      act={() => api(`${INVITATIONS}/${encodeURIComponent(i.id)}/decline`, {})}
      after={after}
    />
  );
}

function NewOrganization({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Answer | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await api<{ id: string }>("/api/organizations", { name: name.trim() });
            if (r.ok) await openOrganization(r.data.id, (x) => x.ok && router.push("/settings/members"));
            setBusy(false);
            if (!r.ok) return setRefused(r);
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>{O.make}</DialogTitle>
            <DialogDescription>{O.makeHint}</DialogDescription>
          </DialogHeader>
          <DialogPanel className="space-y-4">
            {refused && <Problem text={said(refused)} />}
            <Field>
              <FieldLabel>{O.name}</FieldLabel>
              <Input autoFocus name="organization" autoComplete="organization" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>{T.settings.cancel}</DialogClose>
            <Button type="submit" loading={busy} disabled={!name.trim()}>{O.makeGo}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
