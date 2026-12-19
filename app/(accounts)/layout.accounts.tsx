// The frame around the sign-in, account and setup pages. Built only when MODE is owner or accounts (next.config.ts).
import type { Metadata } from "next";
import Link from "next/link";
import { Signal } from "@/components/wall";
import { T } from "@/lib/accounts-text";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AccountsLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="flex min-h-14 shrink-0 items-center border-b px-5 py-2 max-sm:pl-4">
        <Link href="/" className="flex items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={T.backToWall}>
          <Signal state="ok" className="size-2.5" />
          <span className="text-[17px] font-medium tracking-tight">{T.appName}</span>
        </Link>
      </header>
      <main className="flex flex-1 justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </>
  );
}
