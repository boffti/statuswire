# The wall with accounts (MODE owner or accounts), served by server/node.ts with a SQLite file in /data.
# Build from the repo root: docker build -f server/Dockerfile -t statuswire-accounts .
# Run: see docs/self-host-accounts.md. For Open mode use the Dockerfile at the root.
FROM node:24.23.0-alpine3.23 AS build
WORKDIR /app
# better-sqlite3's npm package holds a prebuilt binary for Linux on x64 and arm64 (musl included), and that is what
# runs; on other processors it is compiled here, hence the compilers. Either way pnpm runs node-gyp for it, which
# downloads Node's header files from nodejs.org.
RUN apk add --no-cache python3 make g++ && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG MODE=accounts
# open or closed. The pages offer visitors "Sign in" only when it is open, so it is set here, at build time.
ARG SIGNUP=closed
# Optional, as in the root Dockerfile: inlined into the page at build time.
ARG NEXT_PUBLIC_FEEDS_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN MODE=$MODE SIGNUP=$SIGNUP pnpm build:static && CI=1 pnpm prune --prod

FROM node:24.23.0-alpine3.23
# The server runs in the mode and sign-up the pages were built for.
ARG MODE=accounts
ARG SIGNUP=closed
ENV MODE=$MODE SIGNUP=$SIGNUP NODE_ENV=production PORT=3000 DB_FILE=/data/statuswire.db STATIC_DIR=out
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/out ./out
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1
CMD ["node", "server/node.ts"]
