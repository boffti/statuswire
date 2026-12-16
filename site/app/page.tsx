import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Signal } from "@/components/wall";
import { cn } from "@/lib/utils";
import { Live } from "~/components/live";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const H2 = "text-[clamp(26px,2.8vw,38px)] leading-tight font-medium tracking-[-0.03em] text-balance";
const LEDE = "mt-3 max-w-[44ch] text-secondary-foreground";
const SPLIT = "grid gap-x-16 gap-y-8 lg:grid-cols-[340px_minmax(0,1fr)]";
const CODE = "overflow-x-auto rounded-xl border bg-card px-5 py-4 font-mono text-[13.5px] leading-[1.7] text-secondary-foreground";
const GH = "https://github.com/boffti/statuswire";

function Code({ lines }: { lines: [string, string?][] }) {
  return (
    <pre className={CODE}>
      {lines.map(([a, b], i) => (
        <span key={i} className="block min-h-[1.7em]">
          {a.startsWith("#") ? <span className="text-muted-foreground">{a}</span> : <><span className="text-foreground">{a}</span>{b}</>}
        </span>
      ))}
    </pre>
  );
}

export default function Page() {
  return (
    <>
      <header className={cn(EDGE, "flex h-16 items-center gap-7")}>
        <Link href="/" className="flex items-center gap-2.5 font-medium tracking-[-0.01em]">
          <Signal state="ok" />
          statuswire
        </Link>
        <nav className="ml-auto flex gap-6 text-sm text-secondary-foreground max-md:hidden">
          {[["#run", "Run your own"], ["#feed", "The feed"], ["#trust", "Trust"], [GH, "GitHub"]].map(([href, label]) => (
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

        <section className={cn(EDGE, "border-t py-28")}>
          <p className="max-w-[24ch] text-[clamp(30px,3.8vw,56px)] leading-[1.08] font-medium tracking-[-0.035em] text-balance">
            Tools that put status pages in one place charge $15 to $300 a month. statuswire has no paid tier.
          </p>
          <p className="mt-6 max-w-[56ch] text-secondary-foreground">
            There is nothing to sign up for. Your list of services is saved in your browser, and the wall, the reader and the feed service are public under the MIT licence.
          </p>
          <Button size="lg" className="mt-8" render={<a href="https://app.statuswire.foo" />}>
            Open the wall
          </Button>
        </section>

        <section id="run" className={cn(EDGE, SPLIT, "scroll-mt-4 border-t py-24")}>
          <div>
            <h2 className={H2}>Run your own</h2>
            <p className={LEDE}>The wall is one container. Build it, run it, and it reads each vendor straight from the browser. It contacts no one else unless you set a feed address.</p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button variant="outline" render={<a href={`${GH}/blob/main/docs/docker.md`} />}>Docker guide</Button>
              <Button variant="outline" render={<a href={GH} />}>Source</Button>
            </div>
          </div>
          <Code
            lines={[
              ["# build the wall"],
              ["docker build", " -t statuswire ."],
              [""],
              ["# run it"],
              ["docker run", " -p 3000:3000 statuswire"],
              [""],
              ["# optional: paint from a feed service first"],
              ["docker build", " --build-arg NEXT_PUBLIC_FEEDS_URL=https://feeds.statuswire.foo -t statuswire ."],
            ]}
          />
        </section>

        <section id="feed" className={cn(EDGE, SPLIT, "scroll-mt-4 border-t py-24")}>
          <div>
            <h2 className={H2}>Or just read the feed</h2>
            <p className={LEDE}>One address returns the state of every service. No key, any website may call it, and answers are fresh to the minute. This page is built on it.</p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button variant="outline" render={<a href="https://feeds.statuswire.foo/v1/current.json" />}>current.json</Button>
              <Button variant="outline" render={<a href="https://github.com/boffti/statuswire-feeds" />}>Feed source</Button>
            </div>
          </div>
          <Code
            lines={[
              ["curl", " https://feeds.statuswire.foo/v1/current.json"],
              ["curl", " https://feeds.statuswire.foo/v1/vendors.json"],
              ["curl", " https://feeds.statuswire.foo/v1/vendors/github.json"],
              [""],
              ["# each service in current.json"],
              ["", '"github": { "state": "ok", "open": [], "last": { "title": "…", "phase": "Resolved" } }'],
            ]}
          />
        </section>

        <section id="trust" className={cn(EDGE, SPLIT, "scroll-mt-4 border-t py-24")}>
          <div>
            <h2 className={H2}>What it reads, stores and sends</h2>
            <p className={LEDE}>The full account is one page in the repo, and a check fails the build if the code names an outside address that page does not list.</p>
            <Button variant="outline" className="mt-6" render={<a href={`${GH}/blob/main/TRUST.md`} />}>
              Read the trust page
            </Button>
          </div>
          <dl className="border-t">
            {[
              ["Read-only", "It never changes anything in a vendor account."],
              ["Public pages only", "It reads what vendors already publish, and says so plainly when a page cannot be read."],
              ["Stored in your browser", "Your list of services stays on your device."],
              ["No hidden traffic", "Every outbound connection is listed. A copy you run sends us nothing unless you point it at our feed."],
            ].map(([k, v]) => (
              <div key={k} className="grid gap-x-5 gap-y-1 border-b py-4 text-[15px] sm:grid-cols-[200px_minmax(0,1fr)]">
                <dt className="font-medium">{k}</dt>
                <dd className="text-secondary-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className={cn(EDGE, "flex flex-wrap gap-x-7 gap-y-3 border-t pt-7 pb-10 text-sm text-muted-foreground")}>
        <span>statuswire is MIT licensed. Vendor names belong to their owners.</span>
        <span className="flex gap-6 sm:ml-auto">
          {[[GH, "GitHub"], [`${GH}/blob/main/TRUST.md`, "Trust"], [`${GH}/blob/main/SECURITY.md`, "Security"]].map(([href, label]) => (
            <a key={label} href={href} className="transition-colors duration-150 hover:text-foreground">
              {label}
            </a>
          ))}
        </span>
      </footer>
    </>
  );
}
