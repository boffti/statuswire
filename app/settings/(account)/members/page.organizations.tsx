"use client";

// Who belongs to the open organization, and who is invited. The controls show only to someone who may use them (the
// server says who with canManage, and decides again on every request).
import { useState } from "react";
import { Confirm, done, Pending, Problem, Row, Rows, Section, WithOrganization } from "@/components/settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type Answer, api, isManager, type Member, type Organization, said, type Waiting, when } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, ORGANIZATIONS, useAnswer } from "@/lib/answers";
import { LIMITS } from "@/server/limits";

const M = T.members;
const called = (m: Member) => m.name || m.email;
// The roles this person may give. Never Owner: that is handing over (General).
const givable = (mine: string) => (mine === "owner" ? ["admin", "member", "viewer"] : ["member", "viewer"]);

export default function Members() {
  return <WithOrganization>{(o) => <People key={o.id} organization={o} />}</WithOrganization>;
}

function People({ organization: o }: { organization: Organization }) {
  const path = `/api/organizations/${encodeURIComponent(o.id)}`;
  const manages = isManager(o.role);
  const members = useAnswer<{ members: Member[] }>(`${path}/members`);
  const [inviting, setInviting] = useState({ n: 0, open: false });
  const [refused, setRefused] = useState<Answer | null>(null);
  // Someone's own role may be what changed, so the organization is asked about too.
  const again = () => ask(`${path}/members`, ORGANIZATIONS, ...(manages ? [`${path}/invitations`] : []));

  async function setRole(m: Member, role: string) {
    const r = await api(`${path}/members/${encodeURIComponent(m.id)}/role`, { role });
    setRefused(r.ok ? null : r);
    if (r.ok) done(M.roleChanged(called(m), T.roles[role]));
    await again();
  }

  return (
    <>
      <Section title={T.settings.members} hint={M.hint(o.name)} action={manages && <Button size="sm" onClick={() => setInviting((x) => ({ n: x.n + 1, open: true }))}>{M.invite}</Button>}>
        <div className="space-y-4">
          {refused && <Problem text={said(refused)} />}
          {!members.data ? (
            <Pending known={members} path={`${path}/members`} />
          ) : (
            <Rows>
              {members.data.members.map((m) => (
                <Row key={m.id} name={called(m)} title={<>{called(m)}{m.you && ` ${M.you}`}</>} note={m.name && m.email}>
                  {m.canManage ? (
                    <>
                      <RoleSelect label={M.roleOf(called(m))} roles={givable(o.role)} value={m.role} onChange={(role) => setRole(m, role)} />
                      <Confirm
                        trigger={<Button size="sm" variant="outline" aria-label={`${M.remove} ${called(m)}`}>{M.remove}</Button>}
                        title={M.removeTitle(called(m))}
                        text={M.removeWhat(m.email, o.name)}
                        go={M.remove}
                        act={() => api(`${path}/members/${encodeURIComponent(m.id)}/remove`, {})}
                        after={again}
                      />
                    </>
                  ) : (
                    <Badge variant="outline">{T.roles[m.role] ?? m.role}</Badge>
                  )}
                </Row>
              ))}
            </Rows>
          )}
        </div>
      </Section>
      {manages && <Invitations path={path} />}
      {manages && <Invite key={inviting.n} organization={o} path={path} open={inviting.open} onClose={() => setInviting((x) => ({ ...x, open: false }))} />}
    </>
  );
}

function RoleSelect({ label, roles, value, onChange, wide }: { label?: string; roles: string[]; value: string; onChange: (role: string) => void; wide?: boolean }) {
  return (
    <Select value={value} onValueChange={(v: string | null) => v && v !== value && onChange(v)} items={roles.map((r) => ({ value: r, label: T.roles[r] }))}>
      <SelectTrigger size={wide ? "default" : "sm"} aria-label={label} className={wide ? undefined : "w-28 min-w-28"}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {roles.map((r) => (
          <SelectItem key={r} value={r}>{T.roles[r]}</SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function Invitations({ path }: { path: string }) {
  const list = `${path}/invitations`;
  const known = useAnswer<{ invitations: Waiting[] }>(list);
  const [refused, setRefused] = useState<Answer | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function sendAgain(i: Waiting) {
    setBusy(i.id);
    const r = await api(`${list}/${encodeURIComponent(i.id)}/send`, {});
    setBusy(null);
    setRefused(r.ok ? null : r);
    if (r.ok) done(M.sent(i.email));
    await ask(list);
  }

  return (
    <Section title={M.waiting} hint={M.waitingHint}>
      <div className="space-y-4">
        {refused && <Problem text={said(refused)} />}
        {!known.data ? (
          <Pending known={known} path={list} />
        ) : !known.data.invitations.length ? (
          <p className="text-sm text-muted-foreground">{M.waitingNone}</p>
        ) : (
          <Rows>
            {known.data.invitations.map((i) => (
              <Row key={i.id} name={i.email} title={i.email} note={M.invited(when(i.invitedAt), T.roles[i.role] ?? i.role, when(i.expiresAt))}>
                {i.canManage && (
                  <>
                    <Button size="sm" variant="outline" aria-label={`${M.again} to ${i.email}`} loading={busy === i.id} disabled={!!busy} onClick={() => sendAgain(i)}>
                      {M.again}
                    </Button>
                    <Confirm
                      trigger={<Button size="sm" variant="outline" aria-label={`${M.cancel} the invitation to ${i.email}`}>{M.cancel}</Button>}
                      title={M.cancelTitle}
                      text={M.cancelWhat(i.email)}
                      go={M.cancelGo}
                      keep={M.cancelKeep}
                      act={() => api(`${list}/${encodeURIComponent(i.id)}/cancel`, {})}
                      after={() => ask(list)}
                    />
                  </>
                )}
              </Row>
            ))}
          </Rows>
        )}
      </div>
    </Section>
  );
}

function Invite({ organization: o, path, open, onClose }: { organization: Organization; path: string; open: boolean; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Answer | null>(null);
  return (
    <Dialog open={open} onOpenChange={(x) => !x && onClose()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await api(`${path}/invitations`, { email: email.trim(), role });
            setBusy(false);
            if (!r.ok) return setRefused(r);
            onClose();
            done(M.sent(email.trim()));
            await ask(`${path}/invitations`);
          }}
        >
          <DialogHeader>
            <DialogTitle className="leading-snug break-words">{M.inviteTitle(o.name)}</DialogTitle>
            <DialogDescription>{M.inviteHint(LIMITS.invitationSeconds / 86_400)}</DialogDescription>
          </DialogHeader>
          <DialogPanel className="space-y-4">
            {refused && <Problem text={said(refused)} />}
            <Field>
              <FieldLabel>{M.email}</FieldLabel>
              <Input autoFocus type="email" name="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel>{M.role}</FieldLabel>
              <RoleSelect wide roles={givable(o.role)} value={role} onChange={setRole} />
              {o.role === "owner" && <FieldDescription>{M.roleHint}</FieldDescription>}
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>{T.settings.cancel}</DialogClose>
            <Button type="submit" loading={busy} disabled={!email.trim()}>{M.inviteGo}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
