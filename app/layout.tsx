import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { use } from "react";
import "./globals.css";
import { Analytics, NOT_COUNTED } from "@/components/analytics";
import { ToastProvider } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const geistHeading = Geist({ subsets: ["latin"], variable: "--font-heading" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

const title = "statuswire";
const description = "Every status page you depend on, in one place. Free, open source, no account.";
// The address the wall is served from, for the preview that chat apps show for a shared link: WALL_URL. The server build
// reads it when it runs, so one image serves any address, and without it the preview names no address and has no picture.
// The static build has no server to ask, so there it is fixed at build time. One picture for every link: the wall in a
// view link sits after #, which never reaches a server.
function address(): string | undefined {
  if (process.env.NEXT_PUBLIC_NO_RELAY) return process.env.WALL_URL ?? "https://app.statuswire.foo";
  const set = process.env.WALL_URL;
  return set && URL.canParse(set) ? set : undefined;
}

export function generateMetadata(): Metadata {
  const site = address();
  const about = { title, description };
  if (!site) return { ...about, openGraph: { ...about, type: "website", siteName: title }, twitter: { card: "summary", ...about } };
  return {
    metadataBase: new URL(site),
    title,
    description,
    openGraph: { title, description, type: "website", url: "/", siteName: title, images: [{ url: "/og.png", width: 1200, height: 630, alt: "statuswire: Is it us, or them?" }] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}

// Pick light or dark before first paint: the person's own choice if they made one (statuswire:theme), else the system setting.
// The page calls window.__theme() again after the choice changes.
const themeScript = `(()=>{const m=matchMedia('(prefers-color-scheme: dark)');const s=()=>{let k;try{k=localStorage.getItem('statuswire:theme')}catch{}document.documentElement.classList.toggle('dark',k==='dark'||(k!=='light'&&m.matches))};s();m.addEventListener('change',s);window.__theme=s})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  // The server build renders each page when it is asked for, because its settings are read when it runs, not when the
  // image was built: WALL_URL above, and FEEDS_URL, which tells the page there is a feed service at /feeds (lib/live.ts).
  // `use` and not `await`, so that the static build's layout stays a plain function.
  if (!process.env.NEXT_PUBLIC_NO_RELAY) use(connection());
  const feeds = !process.env.NEXT_PUBLIC_NO_RELAY && process.env.FEEDS_URL ? { "data-feeds": "/feeds" } : {};
  return (
    <html lang="en" {...feeds} suppressHydrationWarning className={cn("h-full antialiased font-sans", geist.variable, geistHeading.variable, geistMono.variable)}>
      <head>
        {/* The page has its own dark theme. This asks Dark Reader to leave it alone, which also stops it editing icons before React loads. */}
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ToastProvider>{children}</ToastProvider>
        {/* No page views from /embed: an embedded wall sits on someone else's site, and must not count their visitors.
            None from the sign-in, welcome, setup, invitation and account settings pages either: they are about one person,
            and two of them are opened with a secret in their address. Links into them are full page loads, so a counter loaded on
            another page is gone by then. With neither analytics variable set (any build of your own), nothing loads. */}
        <Analytics skipPath={NOT_COUNTED} />
      </body>
    </html>
  );
}
