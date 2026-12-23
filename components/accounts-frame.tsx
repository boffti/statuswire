// The frame around the pages that stand on their own: sign-in, welcome, setup and an invitation.
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { T } from "@/lib/accounts-text";

export function AccountsFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="flex min-h-14 shrink-0 items-center border-b px-5 py-2 max-sm:pl-4">
        <Link href="/" className="flex items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={T.backToWall}>
          <BrandMark />
          <span className="text-[17px] font-medium tracking-tight">{T.appName}</span>
        </Link>
      </header>
      <main className="flex flex-1 justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </>
  );
}
