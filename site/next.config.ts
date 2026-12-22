import type { NextConfig } from "next";

// The landing page at statuswire.foo. A second app in the same repo, so it draws services with the dashboard's own
// components (components/wall.tsx, components/ui). Built to plain files: it needs no server.
// Run from the repo root: `pnpm site` (dev, port 3501) or `pnpm site:build` (writes site/out).
const nextConfig: NextConfig = {
  output: "export",
  env: { NEXT_PUBLIC_FEEDS_URL: process.env.NEXT_PUBLIC_FEEDS_URL ?? "https://feeds.statuswire.foo" },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
