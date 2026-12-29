import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FeedLine } from "~/components/feed-line";
import { Live } from "~/components/live";
import { NetworkPanel } from "~/components/network";
import { TopBar } from "~/components/top-bar";

const EDGE = "px-[clamp(20px,4vw,56px)]";
const LEDE = "mt-3 max-w-[44ch] text-secondary-foreground";
const GH = "https://github.com/boffti/statuswire";

export default function Page() {
  return (
    <>
      <TopBar edge={EDGE} />

      <main>
        <Live
          trust={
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
              <NetworkPanel />
            </section>
          }
        />
      </main>

      <footer className={cn(EDGE, "flex flex-wrap items-center gap-x-7 gap-y-3 border-t pt-7 pb-10 text-sm text-muted-foreground")}>
        <FeedLine />
        <span>statuswire is MIT licensed. Vendor names belong to their owners.</span>
        <span className="flex flex-wrap gap-x-6 gap-y-3 sm:ml-auto">
          {[
            [GH, "GitHub"],
            [`${GH}/blob/main/TRUST.md`, "Trust"],
            [`${GH}/blob/main/SECURITY.md`, "Security"],
            ["/privacy", "Privacy"],
            ["/terms", "Terms"],
            ["/support", "Support"],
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
