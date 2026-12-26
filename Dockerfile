# statuswire dashboard, the wall. Build: docker build -t statuswire .    Run: docs/self-host.md
# Settings are read when it starts, so one image fits every install: FEEDS_URL, WALL_URL, RELAY_CLIENT_IP_HEADER.
FROM node:24.23.0-alpine3.23@sha256:5628fc5dfc8988bba1d56977ef27a39c4d42e3f33f6cf59c207e19e1379c8b35 AS build
WORKDIR /app
# pnpm version comes from package.json "packageManager".
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# --ignore-scripts: the build scripts pnpm-workspace.yaml allows are for the accounts server (server/Dockerfile);
# the wall needs none of them.
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
# Only for a feed service at a public address of its own, which browsers then read directly: fixed at build time, and it
# wins over FEEDS_URL. No default: the wall never falls back to the hosted feed service (lib/live.ts).
ARG NEXT_PUBLIC_FEEDS_URL
ENV NEXT_TELEMETRY_DISABLED=1
# Next copies an image library (sharp, with libvips) into every standalone server. The wall has it off (next.config.ts).
RUN pnpm build \
 && rm -rf .next/standalone/node_modules/.pnpm/sharp@* .next/standalone/node_modules/.pnpm/@img* \
 && node --experimental-strip-types --no-warnings scripts/licences.ts > licences.txt

FROM node:24.23.0-alpine3.23@sha256:5628fc5dfc8988bba1d56977ef27a39c4d42e3f33f6cf59c207e19e1379c8b35
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/LICENSE /app/THIRD_PARTY_NOTICES.md /app/licences.txt ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/" || exit 1
CMD ["node", "server.js"]
