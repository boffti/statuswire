import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@/components/analytics";
import { cn } from "@/lib/utils";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "statuswire: is it us, or them?",
  description: "statuswire reads the status pages of the services you depend on and shows them on one wall. Free, open source, no account, and you can run your own.",
};

// Light or dark before first paint, from the system setting, as the dashboard does when nobody has picked one.
const themeScript = `(()=>{const m=matchMedia('(prefers-color-scheme: dark)');const s=()=>document.documentElement.classList.toggle('dark',m.matches);s();m.addEventListener('change',s)})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={cn("antialiased font-sans", geist.variable, geistMono.variable)}>
      <head>
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="mx-auto max-w-[1440px] bg-background text-foreground">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
