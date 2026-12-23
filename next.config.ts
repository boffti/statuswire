import type { NextConfig } from "next";

// `pnpm build:static` writes the wall as plain files (out/) for a host with no server. The relay (app/api/feed) is a
// server route, so it is left out of that build: its file is route.server.ts, which only the server build counts as a route.
const plain = process.env.STATICWALL === "1";
// MODE: open (the default) builds the wall exactly as before. owner or accounts also build the sign-in, account and
// setup pages (files named page.accounts.tsx), which call the accounts server in server/. Those pages exist only in the
// static build: the server they talk to serves out/ itself (server/node.ts) or sits beside it (server/wrangler.jsonc).
const mode = process.env.MODE || "open";
if (!["open", "owner", "accounts"].includes(mode)) throw new Error(`MODE must be open, owner or accounts, not "${mode}"`);
if (mode !== "open" && !plain) throw new Error("MODE owner and accounts build with `pnpm build:static` (STATICWALL=1); see docs/self-host-accounts.md");
// Those about organizations and invitations (page.organizations.tsx) exist only in Accounts mode.
const accountPages = mode === "open" ? [] : mode === "owner" ? ["accounts.tsx"] : ["accounts.tsx", "organizations.tsx"];
// SIGNUP: closed (the default) or open, the same value the accounts server reads. The wall offers "Sign in"
// either way; with it closed, it asks the server nothing until this browser has used a sign-in page (lib/account-hint.ts).
const signUp = process.env.SIGNUP || "closed";
if (!["open", "closed"].includes(signUp)) throw new Error(`SIGNUP must be open or closed, not "${signUp}"`);

const nextConfig: NextConfig = {
  // Otherwise a self-contained server for the Docker image (see Dockerfile).
  output: plain ? "export" : "standalone",
  pageExtensions: plain ? [...accountPages, "tsx", "ts"] : ["server.ts", "tsx", "ts"],
  env: { NEXT_PUBLIC_NO_RELAY: plain ? "1" : "", NEXT_PUBLIC_MODE: mode, NEXT_PUBLIC_SIGNUP: mode === "open" ? "closed" : signUp },
  // Next cannot write plain files with Cache Components on. The wall is one client page, so it loses nothing.
  cacheComponents: !plain,
  partialPrefetching: !plain,
  // Only /embed may be shown inside another site's page, as in public/_headers. That file is for the static build, whose
  // host sends the headers: Next warns about headers() there.
  ...(!plain && {
    headers: async () => [
      { source: "/((?!embed$).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/embed", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
    ],
  }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
