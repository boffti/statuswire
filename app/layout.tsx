import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Analytics } from "@/components/analytics";
import { ToastProvider } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const geistHeading = Geist({ subsets: ["latin"], variable: "--font-heading" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "statuswire",
  description: "Every status page you depend on, in one place. Free, open source, no account.",
};

// Pick light or dark before first paint: the person's own choice if they made one (statuswire:theme), else the system setting.
// The page calls window.__theme() again after the choice changes.
const themeScript = `(()=>{const m=matchMedia('(prefers-color-scheme: dark)');const s=()=>{let k;try{k=localStorage.getItem('statuswire:theme')}catch{}document.documentElement.classList.toggle('dark',k==='dark'||(k!=='light'&&m.matches))};s();m.addEventListener('change',s);window.__theme=s})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={cn("h-full antialiased font-sans", geist.variable, geistHeading.variable, geistMono.variable)}>
      <head>
        {/* The page has its own dark theme. This asks Dark Reader to leave it alone, which also stops it editing icons before React loads. */}
        <meta name="darkreader-lock" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ToastProvider>{children}</ToastProvider>
        <Analytics />
      </body>
    </html>
  );
}
