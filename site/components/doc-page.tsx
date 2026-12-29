// The plain pages: privacy, terms and support. App directories ask for all three at addresses of their own.
import { TopBar } from "~/components/top-bar";

const EDGE = "px-[clamp(20px,4vw,56px)]";
export const GH = "https://github.com/boffti/statuswire";
export const FEEDS_GH = "https://github.com/boffti/statuswire-feeds";

export function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="text-foreground underline decoration-muted-foreground underline-offset-4 transition-colors duration-150 hover:decoration-foreground">
      {children}
    </a>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-[22px] font-medium tracking-[-0.02em]">{title}</h2>
      <div className="mt-4 space-y-4 text-[17px] leading-relaxed text-pretty text-secondary-foreground [&_li]:mt-2 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </section>
  );
}

export function DocPage({ title, lede, updated, children }: { title: string; lede: string; updated?: string; children: React.ReactNode }) {
  return (
    <>
      <TopBar edge={EDGE} />
      <main className={`${EDGE} pt-16 pb-24`}>
        <article className="max-w-[68ch]">
          <h1 className="text-[clamp(36px,4.8vw,64px)] leading-[1.02] font-medium tracking-[-0.04em]">{title}</h1>
          <p className="mt-5 text-lg text-pretty text-secondary-foreground">{lede}</p>
          {updated && <p className="mt-3 text-sm text-muted-foreground">Last changed on {updated}</p>}
          {children}
        </article>
      </main>
      <footer className={`${EDGE} flex flex-wrap gap-x-6 gap-y-3 border-t pt-7 pb-10 text-sm text-muted-foreground`}>
        {[
          ["/", "statuswire"],
          ["/privacy", "Privacy"],
          ["/terms", "Terms"],
          ["/support", "Support"],
          [GH, "GitHub"],
        ].map(([href, label]) => (
          <a key={label} href={href} className="transition-colors duration-150 hover:text-foreground">
            {label}
          </a>
        ))}
      </footer>
    </>
  );
}
