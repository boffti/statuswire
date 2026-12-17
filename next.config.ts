import type { NextConfig } from "next";

// `pnpm build:static` writes the wall as plain files (out/) for a host with no server. The relay (app/api/feed) is a
// server route, so it is left out of that build: its file is route.server.ts, which only the server build counts as a route.
const plain = process.env.STATICWALL === "1";

const nextConfig: NextConfig = {
  // Otherwise a self-contained server for the Docker image (see Dockerfile).
  output: plain ? "export" : "standalone",
  pageExtensions: plain ? ["tsx", "ts"] : ["server.ts", "tsx", "ts"],
  env: { NEXT_PUBLIC_NO_RELAY: plain ? "1" : "" },
  // Next cannot write plain files with Cache Components on. The wall is one client page, so it loses nothing.
  cacheComponents: !plain,
  partialPrefetching: !plain,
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
