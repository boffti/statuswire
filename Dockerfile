# statuswire dashboard. Build: docker build --build-arg NEXT_PUBLIC_FEEDS_URL=... -t statuswire .
# Base pinned to an exact version; to pin by digest see docs/docker.md.
FROM node:24.23.0-alpine3.23 AS build
WORKDIR /app
# pnpm version comes from package.json "packageManager".
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# NEXT_PUBLIC_* values are inlined into the client bundle at build time.
# No default: without --build-arg the wall uses no feed service and reads every
# vendor from the browser (lib/live.ts). It never falls back to the hosted one.
ARG NEXT_PUBLIC_FEEDS_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

FROM node:24.23.0-alpine3.23
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/" || exit 1
CMD ["node", "server.js"]
