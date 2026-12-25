"use client";

// What Accounts mode adds to the pages that show the person's walls: keeping them in step with the server
// (lib/wall-sync.ts), the question about walls made in this browser before signing in, and one quiet line while a change
// is not saved. Loaded only in an Accounts build (components/app-shell.tsx, components/walls.tsx).
import { useState, useSyncExternalStore } from "react";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Organization, Organizations } from "@/lib/accounts-api";
import { T } from "@/lib/accounts-text";
import { ORGANIZATIONS, useAnswer } from "@/lib/answers";
import { copyWalls, look, notLoaded, notNow, offered, offeredTo, onStatus, unsavedLine, useWallsInStep } from "@/lib/wall-sync";

const W = T.walls;

// quiet: TV mode and full screen, where there is nobody to ask.
export function AccountWalls({ quiet }: { quiet: boolean }) {
  useWallsInStep();
  const line = useSyncExternalStore(onStatus, unsavedLine, () => "");
  const missing = useSyncExternalStore(onStatus, notLoaded, () => "");
  if (quiet) return null;
  return (
    <>
      <Question />
      {(line || missing) && (
        <div role="status" className="sticky bottom-0 z-20 flex shrink-0 items-center gap-3 border-t bg-background px-5 py-1.5 text-xs text-muted-foreground max-sm:px-4">
          {line || W.notLoaded(missing)}
          {missing && (
            <Button variant="outline" size="xs" onClick={look}>
              {T.settings.tryAgain}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

// The browser's own walls that could be copied, and where to. The list of organizations is asked for only when there is
// such a wall. fresh: leaves out those the person said "Not now" to.
function useOffer(fresh: boolean) {
  const id = useSyncExternalStore(onStatus, () => offeredTo(fresh), () => null);
  const { data } = useAnswer<Organizations>(id ? ORGANIZATIONS : null, true);
  const orgs = data?.organizations.map((o) => o.id) ?? [];
  const list = useSyncExternalStore(onStatus, () => (orgs.length ? offered(orgs, fresh) : ""), () => "");
  const to = data?.organizations.find((o) => o.id === id);
  return to && list ? { ids: list.split(" "), to, orgs, several: orgs.length > 1 } : null;
}

function Question() {
  const now = useOffer(true);
  // Kept while the dialog closes, so its words do not change during the closing animation.
  const [asked, setAsked] = useState<{ ids: string[]; to: Organization; several: boolean } | null>(null);
  const [copying, setCopying] = useState(""); // closes at the click, while the copy may wait for the server's last answer
  if (now && (asked?.ids.join() !== now.ids.join() || asked.to !== now.to)) setAsked(now);
  if (!asked) return null;
  const n = asked.ids.length;
  return (
    <AlertDialog open={!!now && now.ids.join() !== copying} onOpenChange={(open) => !open && now && notNow(now.ids)}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle className="leading-snug break-words">{W.ask(n, asked.several ? asked.to.name : W.yourAccount)}</AlertDialogTitle>
          <AlertDialogDescription>
            {W.askStays(n)}
            {asked.to.people > 1 && ` ${W.askSeen(asked.to.name)}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{W.notNow}</AlertDialogClose>
          <Button
            onClick={() => {
              if (!now) return;
              setCopying(now.ids.join());
              void copyWalls(now.to.id, now.ids, now.orgs);
            }}
          >
            {W.copy}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

// On the Walls page: the way to copy them later.
export function CopyLater() {
  const now = useOffer(false);
  if (!now) return null;
  return (
    <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
      <span>
        {W.later(now.ids.length, now.to.name)}
        {now.to.people > 1 && ` ${W.askSeen(now.to.name)}`}
      </span>
      <Button variant="outline" size="sm" onClick={() => void copyWalls(now.to.id, now.ids, now.orgs)}>
        {W.copy}
      </Button>
    </div>
  );
}
