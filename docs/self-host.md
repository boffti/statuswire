# Run statuswire yourself

There are four ways to run statuswire:

| Way | What you run | Who reads the vendors' status pages |
| --- | --- | --- |
| The hosted wall, [app.statuswire.foo](https://app.statuswire.foo) | Nothing | The hosted feed service |
| The wall alone ([docker.md](docker.md)) | One container | Each visitor's browser, directly |
| The wall with your own feed service (this page) | Two containers, with Docker Compose | Your feed service on a timer, and each visitor's browser |
| The wall with your own feed service on Cloudflare | A Worker on your Cloudflare account ([how](https://github.com/boffti/statuswire-feeds/blob/main/docs/run-your-own.md#on-cloudflare)), and the wall built with its address | Your feed service on a timer, and each visitor's browser |

With your own feed service, nothing goes to the hosted service and nothing sends analytics. It also gives you badges, logos, the MCP server and, if you turn them on, alerts to Slack, Discord or any webhook. Sign-in accounts are a separate setup: [self-host-accounts.md](self-host-accounts.md).

## What you need

Docker with Compose (`docker compose version` answers; tested with Docker 27.5 and Compose 5.8), and git. The images are built on your machine from the two repositories; no image is downloaded but `node:24.23.0-alpine3.23`.

## Start it

```bash
git clone https://github.com/boffti/statuswire.git
git clone https://github.com/boffti/statuswire-feeds.git
cd statuswire
cp .env.example .env
docker compose up -d --build
```

The first build takes a few minutes. Then:

- The wall: http://localhost:3080
- The feed service: http://localhost:3081/v1/vendors.json

The feed service starts a pass every minute, as soon as it is up, and reads up to 250 vendors in each, so the first full round takes about 4 minutes. Until its first pass is done, the wall reads each vendor from the browser, as it does without a feed service. `docker compose ps` shows both as `healthy` once they answer.

Both ports are bound to 127.0.0.1, so only this machine can reach them. To change them, set `WALL_PORT` and `FEEDS_PORT` in `.env`, set `FEEDS_PUBLIC_URL` and `WALL_URL` to match, and run `docker compose up -d --build`.

## Reach it from other machines

Put a reverse proxy with TLS (Caddy, nginx, Traefik) in front of both ports, then in `.env`:

- `FEEDS_PUBLIC_URL`: the feed service's address through the proxy, such as `https://feeds.status.example`, and `WALL_URL`: the wall's, such as `https://status.example` (chat apps use it in a shared link's preview). The wall is built with both, so run `docker compose up -d --build` after changing them.
- `CLIENT_IP_HEADER`: the header your proxy sets to the visitor's address. Both services' rate limits count by it. Behind a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/), use `cf-connecting-ip`: Cloudflare sets it to the visitor's address and replaces any the visitor sent ([Cloudflare's headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)). Behind nginx or Caddy, have the proxy set a header such as `x-real-ip`, replacing any the visitor sent, and use that. It can be trusted only while nothing but the proxy or tunnel reaches the ports, which compose binds to 127.0.0.1. Without it, every visitor counts as the proxy.

## Alerts

Alerts are off until `ALERTS_KEY` is set. In `.env`:

```bash
# the output of: openssl rand -base64 32
ALERTS_KEY=
# the wall's address as people open it, such as http://localhost:3080
ALERTS_APP_URL=
```

Keep comments on lines of their own: with no value before it, a comment after `=` becomes the value. Then `docker compose up -d`. Open the wall's alerts page, paste a Slack, Discord or other webhook address, pick vendors, and it sends a test message before saving anything. Keep the key: changing or losing it makes the saved addresses unreadable.

- The feed service connects only to public addresses. A webhook address that resolves to a private, loopback or link-local address (such as another container or a machine on your network) is refused.
- `ALERTS_LOGO_URL`: the feed service's public https address. Slack and Discord fetch vendor logos from it, so it only works once the feed service is reachable from the internet. Empty: messages carry no logos.
- `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`: your own Slack or Discord app, for the Add to Slack and Add to Discord buttons. Set the app's redirect URL to the wall's `/alerts`. Empty: the buttons are hidden and pasting an address works.

If `ALERTS_KEY` is set without `ALERTS_APP_URL`, the feed service does not start and says why: `docker compose logs feeds`.

## Day to day

```bash
docker compose logs -f feeds                  # each pass, and any problem
docker compose exec feeds node --no-warnings src/node.ts backup /data/backup.db
docker compose cp feeds:/data/backup.db ./feeds-backup.db
docker compose down                           # stop; the data stays in the feeds-data volume
```

To update, run `git pull` in both folders, then `docker compose up -d --build`. Database changes are applied when the feed service starts. `docker compose down -v` also deletes the data.

## What runs where

- `feeds`: the statuswire-feeds worker on Node 24 (`src/node.ts` there). Its database and the files it publishes are in the `feeds-data` volume, the only place it can write; the logos are in the image. It runs as a non-root user. Its other settings are in [Run your own](https://github.com/boffti/statuswire-feeds/blob/main/docs/run-your-own.md#in-docker).
- `wall`: the dashboard, built with `FEEDS_PUBLIC_URL` and served by Next.js as in [docker.md](docker.md). It keeps nothing: each visitor's walls stay in their browser.

What each one sends and keeps: [TRUST.md](../TRUST.md) here and TRUST.md in statuswire-feeds.
