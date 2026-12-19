// A sidebar page with nothing on it yet: its name, what it is for, and where to go instead.
import type { ReactNode } from "react";
import { AppShell, type Here } from "@/components/app-shell";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

export function EmptyPage({ here, title, icon, heading, action, children }: { here: Here; title: string; icon: ReactNode; heading: string; action?: ReactNode; children: ReactNode }) {
  return (
    <AppShell here={here} title={title}>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">{icon}</EmptyMedia>
          <EmptyTitle className="font-medium text-base">{heading}</EmptyTitle>
          <EmptyDescription>{children}</EmptyDescription>
        </EmptyHeader>
        {action && <EmptyContent>{action}</EmptyContent>}
      </Empty>
    </AppShell>
  );
}
