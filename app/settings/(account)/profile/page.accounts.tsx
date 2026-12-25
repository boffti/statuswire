"use client";

// The signed-in person: their name, their address, since when, and deleting their account.
import { Confirm, hasOrganizations, NameRow, Row, Rows, Section, useAccount } from "@/components/settings";
import { leaveFrom } from "@/components/sign-out";
import { Button } from "@/components/ui/button";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "@/components/ui/preview-card";
import { hintAccount } from "@/lib/account-hint";
import { api, date } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ask, ME } from "@/lib/answers";

const P = T.profile;

export default function Profile() {
  const { me, organizations, onDeleted } = useAccount();
  const { user } = me;
  // What goes with them, by name: the organizations nobody else is in.
  const alone = organizations.data?.organizations.filter((o) => o.people === 1) ?? [];
  return (
    <Section title={T.settings.profile} hint={hasOrganizations ? P.hint : P.hintOwner}>
      <div className="space-y-4">
        <Rows>
          <NameRow
            label={P.name}
            value={user.name}
            face={user.name || user.email}
            save={async (name) => {
              const r = await api("/api/auth/update-user", { name });
              if (r.ok) await ask(ME);
              return r;
            }}
          />
          <Row title={P.email} note={P.emailHint}>
            <span className="break-all">{user.email}</span>
          </Row>
          <Row title={P.memberSince}>{date(user.memberSince)}</Row>
          {user.instanceAdmin && (
            <Row title={P.instanceAdmin}>
              <PreviewCard>
                <PreviewCardTrigger className="cursor-default underline decoration-dotted underline-offset-4" render={<span tabIndex={0} />}>
                  {P.yes}
                </PreviewCardTrigger>
                <PreviewCardPopup align="end">{P.instanceAdminHint}</PreviewCardPopup>
              </PreviewCard>
            </Row>
          )}
        </Rows>
        <Rows>
          <Row title={P.delete} note={hasOrganizations ? P.deleteHint : P.deleteHintOwner}>
            <Confirm
              trigger={<Button variant="destructive-outline">{P.delete}</Button>}
              title={P.deleteTitle}
              text={
                <>
                  <p>{hasOrganizations ? P.deleteWhat : P.deleteWhatOwner}</p>
                  {alone.length > 0 && (
                    <>
                      <p>{P.deleteOrgs}</p>
                      <ul className="list-inside list-disc">
                        {alone.map((o) => (
                          <li key={o.id}>{o.name}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              }
              go={P.delete}
              keep={P.deleteKeep}
              act={(shown) => leaveFrom(shown, () => api("/api/account/delete", {}))}
              after={() => {
                onDeleted();
                hintAccount(false); // back to the plain wall (lib/account-hint.ts)
              }}
            />
          </Row>
        </Rows>
      </div>
    </Section>
  );
}
