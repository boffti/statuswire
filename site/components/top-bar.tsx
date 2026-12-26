"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Signal } from "@/components/wall";
import { cn } from "@/lib/utils";

const GH = "https://github.com/boffti/statuswire";

// Pinned to the top. Its own "Open the wall" shows only once the hero's buttons (#hero-actions) have scrolled away,
// so the page never shows two at once. Until then it takes no room, and "Sign in" sits at the edge.
export function TopBar({ edge }: { edge: string }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = document.getElementById("hero-actions");
    if (!el) return; // The privacy, terms and support pages have no hero
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <header
      className={cn(
        edge,
        "sticky top-0 z-40 flex h-16 items-center gap-7 border-b bg-background/90 backdrop-blur-md transition-[border-color] duration-200",
        away ? "border-border" : "border-transparent",
      )}
    >
      <Link href="/" className="flex items-center gap-2.5 font-medium tracking-[-0.01em]">
        <Signal state="ok" />
        statuswire
      </Link>
      <nav className="ml-auto flex gap-6 text-sm text-secondary-foreground max-md:hidden">
        {[
          ["/#run", "Run your own"],
          ["/#feed", "The feed"],
          ["/#trust", "Trust"],
          [GH, "GitHub"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="transition-colors duration-150 hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>
      <div className="flex items-center max-md:ml-auto">
        <Button variant="ghost" render={<a href="https://app.statuswire.foo/sign-in" />}>
          Sign in
        </Button>
        <div
          inert={!away}
          className={cn(
            "grid transition-[grid-template-columns,opacity] duration-200 motion-reduce:transition-none",
            away ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
          )}
        >
          <div className="min-w-0 overflow-hidden py-1">
            <Button className="ml-2" render={<a href="https://app.statuswire.foo" />}>Open the wall</Button>
          </div>
        </div>
      </div>
    </header>
  );
}
