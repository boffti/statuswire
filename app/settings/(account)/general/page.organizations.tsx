"use client";

// The open organization itself: its name, handing it over, and deleting it. All three are the Owner's; anyone else reads
// the name and their own role.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirm, done, NameRow, outdated, Pending, Problem, Row, Rows, Section, SignInAgain, WithOrganization } from "@/components/settings";
import { leaveFrom } from "@/components/sign-out";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type Answer, api, type Member, type Organization, said } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, askAll, ME, ORGANIZATIONS, useAnswer } from "@/lib/answers";

const G = T.general;

export default function General() {
  return (
    <Section title={T.settings.general} hint={G.hint}>
      <WithOrganization>{(o, all) => (o.role === "owner" ? <Owners key={o.id} organization={o} only={all.length === 1} /> : <Others organization={o} />)}</WithOrganization>
    </Section>
  );
}

const Others = ({ organization: o }: { organization: Organization }) => (
  <Rows>
    <Row title={G.nameRow}>{o.name}</Row>
    <Row title={G.role}>
      <Badge variant="outline">{T.roles[o.role] ?? o.role}</Badge>
    </Row>
  </Rows>
);

function Owners({ organization: o, only }: { organization: Organization; only: boolean }) {
  const router = useRouter();
  const path = `/api/organizations/${encodeURIComponent(o.id)}`;
  return (
    <div className="space-y-4">
      <Rows>
        <NameRow
          label={G.name}
          value={o.name}
          face={o.name}
          square
          save={async (name) => {
            const r = await api(`${path}/name`, { name });
            if (r.ok) await ask(ORGANIZATIONS, ME);
            return r;
          }}
        />
      </Rows>
      <Rows>
        <Row title={G.handOver} note={o.people > 1 ? G.handOverHint : G.handOverAlone}>
          {o.people > 1 && <HandOver organization={o} path={path} />}
        </Row>
        <Row title={G.delete} note={only ? G.deleteOnly : G.deleteHint}>
          {!only && (
            <Confirm
              trigger={<Button variant="destructive-outline">{G.deleteGo}</Button>}
              title={G.deleteTitle(o.name)}
              text={G.deleteWhat(o.name, o.people - 1)}
              go={G.deleteGo}
              act={(shown) => leaveFrom(shown, () => api(`${path}/delete`, {}), o)}
              after={async () => {
                done(G.deleted(o.name));
                router.push("/settings/organizations");
                await ask(ORGANIZATIONS, ME);
              }}
            />
          )}
        </Row>
      </Rows>
    </div>
  );
}

const called = (m: Member) => m.name || m.email;

function HandOver({ organization: o, path }: { organization: Organization; path: string }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Answer | null>(null);
  const members = useAnswer<{ members: Member[] }>(open ? `${path}/members` : null);
  const others = members.data?.members.filter((m) => !m.you) ?? [];
  const person = others.find((m) => m.id === to);
  const [signedIn, setSignedIn] = useState(false);
  const stale = refused?.data.error === "sign_in_again";
  const blocked = stale && !signedIn;
  return (
    <Dialog
      open={open}
      onOpenChange={(x) => {
        setOpen(x);
        setRefused(null);
        setSignedIn(false);
        setTo(null);
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>{G.choose}</DialogTrigger>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="leading-snug break-words">{G.handOverTitle(o.name)}</DialogTitle>
          <DialogDescription>{person ? G.handOverWhat(called(person)) : G.handOverHint}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          {refused && (stale ? <SignInAgain onDone={() => setSignedIn(true)} /> : <Problem text={said(refused)} />)}
          {!members.data ? (
            <Pending known={members} path={`${path}/members`} />
          ) : (
            <Field>
              <FieldLabel>{G.person}</FieldLabel>
              <Select value={to} onValueChange={(v: string | null) => setTo(v)} items={others.map((m) => ({ value: m.id, label: called(m) }))}>
                <SelectTrigger>
                  <SelectValue placeholder={G.pick} />
                </SelectTrigger>
                <SelectPopup>
                  {others.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {called(m)}
                      {m.name && <span className="block text-xs text-muted-foreground">{m.email}</span>}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{blocked ? T.settings.close : T.settings.cancel}</DialogClose>
          {!blocked && (
            <Button
              variant="destructive"
              loading={busy}
              disabled={!person}
              onClick={async () => {
                if (!person) return;
                setBusy(true);
                setRefused(null);
                setSignedIn(false);
                const r = await api(`${path}/owner`, { memberId: person.id });
                setBusy(false);
                if (!r.ok) {
                  setRefused(r);
                  return void (outdated(r) && askAll());
                }
                setOpen(false);
                done(G.handedOver(called(person)));
                await ask(ORGANIZATIONS, ME);
              }}
            >
              {G.handOverGo}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
