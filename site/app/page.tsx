import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Signal } from "@/components/wall";
import { cn } from "@/lib/utils";
import { FeedLine } from "~/components/feed-line";
import { FeedViewer } from "~/components/feed-viewer";
import { Live } from "~/components/live";
import { NetworkPanel } from "~/components/network";
import { Receipt } from "~/components/receipt";
import { Terminal } from "~/components/terminal";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const H2 = "text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em] text-balance";
const LEDE = "mt-3 max-w-[44ch] text-secondary-foreground";
const GH = "https://github.com/boffti/statuswire";

export default function Page() {
  return (
    <>
      <header className={cn(EDGE, "flex h-16 items-center gap-7")}>
        <Link href="/" className="flex items-center gap-2.5 font-medium tracking-[-0.01em]">
          <Signal state="ok" />
          statuswire
        </Link>
        <nav className="ml-auto flex gap-6 text-sm text-secondary-foreground max-md:hidden">
          {[
            ["#run", "Run your own"],
            ["#feed", "The feed"],
            ["#trust", "Trust"],
            [GH, "GitHub"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="transition-colors duration-150 hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <Button className="max-md:ml-auto" render={<a href="https://app.statuswire.foo" />}>
          Open the wall
        </Button>
      </header>

      <main>
        <Live />

        <section className={cn(EDGE, "flex flex-col items-center gap-14 py-32 text-center")}>
          <div className="flex flex-col items-center">
            <p className="max-w-[22ch] text-[clamp(30px,3.8vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
              Tools that put status pages in one place charge up to $274 a month. statuswire has no paid tier.
            </p>
            <Button size="lg" className="mt-8" render={<a href="https://app.statuswire.foo" />}>
              Open the wall
            </Button>
          </div>
          <div className="w-full text-left">
            <Receipt />
          </div>
        </section>

        <section className={cn(EDGE, "grid grid-cols-1 gap-x-12 gap-y-24 border-t py-24 xl:grid-cols-2")}>
          <div id="run" className="flex min-w-0 scroll-mt-4 flex-col">
            <h2 className={H2}>Run your own</h2>
            <p className={LEDE}>One container, on your own machine.</p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button variant="outline" render={<a href={`${GH}/blob/main/docs/docker.md`} />}>
                Docker guide
              </Button>
              <Button variant="outline" render={<a href={GH} />}>
                Source
              </Button>
            </div>
            <div className="mt-10">
              <Terminal />
            </div>
          </div>
          <div id="feed" className="flex min-w-0 scroll-mt-4 flex-col">
            <h2 className={H2}>Or just read the feed</h2>
            <p className={LEDE}>Every service&rsquo;s state at one address. No key. Open to any website, script or AI agent.</p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button variant="outline" render={<a href="https://github.com/boffti/statuswire-feeds" />}>
                Feed source
              </Button>
            </div>
            <div className="mt-10">
              <FeedViewer />
            </div>
          </div>
        </section>

        <section id="trust" className={cn(EDGE, "scroll-mt-4 border-t py-24")}>
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
            <div>
              <h2 className="max-w-[16ch] text-[clamp(32px,4.4vw,64px)] leading-[1.02] font-medium tracking-[-0.04em] text-balance">What it reads, stores and sends</h2>
              <p className={LEDE}>No hidden traffic.</p>
            </div>
            <Button variant="outline" render={<a href={`${GH}/blob/main/TRUST.md`} />}>
              Read the trust page
            </Button>
          </div>
          <div className="mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          <NetworkPanel />
          <dl className="grid content-start gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-1">
            {[
              ["Read-only", "It never changes anything in a vendor account."],
              ["Public pages only", "Only what vendors already publish."],
              ["Stored in your browser", "No account, no cookies."],
              ["Self-hosted means yours", "Your copy sends us nothing unless you point it at our feed."],
            ].map(([k, v]) => (
              <div key={k} className="border-t pt-4 text-[15px]">
                <dt className="font-medium">{k}</dt>
                <dd className="mt-1 text-secondary-foreground">{v}</dd>
              </div>
            ))}
          </dl>
          </div>
        </section>
      </main>

      <footer className={cn(EDGE, "flex flex-wrap items-center gap-x-7 gap-y-3 border-t pt-7 pb-10 text-sm text-muted-foreground")}>
        <FeedLine />
        <span>statuswire is MIT licensed. Vendor names belong to their owners.</span>
        <span className="flex gap-6 sm:ml-auto">
          {[
            [GH, "GitHub"],
            [`${GH}/blob/main/TRUST.md`, "Trust"],
            [`${GH}/blob/main/SECURITY.md`, "Security"],
          ].map(([href, label]) => (
            <a key={label} href={href} className="transition-colors duration-150 hover:text-foreground">
              {label}
            </a>
          ))}
        </span>
      </footer>
    </>
  );
}
