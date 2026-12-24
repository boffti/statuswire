# Run statuswire yourself

You need Docker with Compose. In an empty folder:

```bash
curl -fO https://statuswire.foo/compose.yaml
docker compose up -d
```

Then open <http://localhost:3080>.

This starts two containers from ready-made images: the wall, and your own feed service, which reads the vendors' status pages. Nothing goes to the hosted service, and nothing sends analytics. No account, database server or settings file is needed.

The wall works at once. For the first minute it reads each vendor from your browser. After that it also gets them from the feed service, which reads up to 250 vendors a minute, so the whole catalogue takes about 4 to 5 minutes the first time. Until then the Feed health page counts the rest as not read yet. After that it reads every service every few minutes, and one with an incident every minute. Your browser still reads each service on your wall directly as well, where the vendor allows it.

You also get badges, vendor logos, the dependency map and an MCP server, all at the wall's own address. The images are for amd64 and arm64 and come from GitHub's registry, `ghcr.io`.

Other ways to run it: [the wall alone](#the-wall-alone), [with accounts](self-host-accounts.md), or [the feed service on Cloudflare](https://github.com/boffti/statuswire-feeds/blob/main/docs/run-your-own.md#on-cloudflare).

## Settings

None is needed. To set one, make a file named `.env` next to `compose.yaml`, with one `NAME=value` on each line, then run `docker compose up -d` again. Put comments on lines of their own.

| Setting | Without it | What it does |
| --- | --- | --- |
| `WALL_URL` | not set | The address people open statuswire at, such as `https://status.example.com`. Links in alerts, the answers for MCP apps and the preview chat apps show for a shared link use it. |
| `WALL_PORT` | `3080` | The port on your machine. |
| `CLIENT_IP_HEADER` | not set | Behind a reverse proxy, the header it sets to the visitor's address ([below](#give-it-a-web-address)). |
| `ALERTS_KEY` | alerts are off | Turns alerts on ([below](#alerts)). |
| `ALERTS_MAX` | `100`, or `10000` with `CLIENT_IP_HEADER` set | The most alerts this install takes. |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | the button is hidden | Your own Slack app, for Add to Slack. |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | the button is hidden | Your own Discord application, for Add to Discord. |
| `MCP_COUNT` | `off` | `on` counts MCP tool calls by day in your own database. |
| `WALL_VERSION`, `FEEDS_VERSION` | `0`, the newest 0.x | The version of each image ([below](#update-it)). |

[.env.example](../.env.example) has them all, ready to fill in.

## Give it a web address

The port is bound to 127.0.0.1, so only your own machine can reach it. To open it to others, put a reverse proxy with TLS in front. One address and one port are enough: the wall passes `/feeds` on to the feed service, which has no port of its own.

In `.env`:

```bash
WALL_URL=https://status.example.com
CLIENT_IP_HEADER=x-real-ip
```

`CLIENT_IP_HEADER` names a header that your proxy sets to the visitor's address, so that limits count each visitor apart. The proxy must replace whatever the visitor sent in it. Set it before you let others add alerts. With it, one network can have 10 alerts. Without it, all visitors share one count, and one person can use up all of `ALERTS_MAX`. In a Caddyfile:

```
status.example.com {
	reverse_proxy 127.0.0.1:3080 {
		header_up X-Real-IP {remote_host}
	}
}
```

In nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3080;
    proxy_set_header X-Real-IP $remote_addr;
}
```

Behind a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/), use `CLIENT_IP_HEADER=cf-connecting-ip`. Cloudflare sets that header and replaces any the visitor sent ([Cloudflare's headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)).

### A proxy that runs in a container

Inside a container, 127.0.0.1 is the container itself. Join the proxy to statuswire's network and point it at `wall:3000`. In the proxy's own Compose file:

```yaml
services:
  proxy: # your proxy's service
    networks: [default, statuswire]
networks:
  statuswire:
    name: statuswire_default
    external: true
```

Then use `wall:3000` in place of `127.0.0.1:3080` in the proxy's settings.

## Connect an MCP app

The MCP server is at `/feeds/mcp` under the wall's address: `http://localhost:3080/feeds/mcp`, or `https://status.example.com/feeds/mcp`.

## Alerts

Alerts to Slack, Discord or any webhook are off until you set a key. Make one:

```bash
openssl rand -base64 32
```

Put it in `.env` with the wall's address:

```bash
ALERTS_KEY=paste-the-key-here
WALL_URL=https://status.example.com
```

With no web address yet, use `WALL_URL=http://localhost:3080`: the links in alerts then work on your machine only. Run `docker compose up -d`, open the wall's Alerts page, and add one. It sends a test message before it saves anything.

- Keep the key. With another one, the addresses people saved cannot be read.
- The feed service connects only to public addresses. A webhook address on your own network is refused.
- Slack and Discord fetch vendor logos from your wall, so messages carry logos only when `WALL_URL` starts with `https://`.
- For the Add to Slack and Add to Discord buttons, make your own Slack or Discord app and set its redirect URL to the wall's `/alerts`. Pasting a webhook address works without.

If a setting is wrong, the feed service does not start and says why: `docker compose logs feeds`. The wall keeps working without it.

## Back up and restore

The feed service keeps its database in the `feeds-data` volume: vendor history and, with alerts on, the saved alerts. The wall keeps nothing: each visitor's walls stay in their browser.

Back up while it runs, as often as you like:

```bash
docker compose exec -T feeds node --no-warnings src/node.ts backup - < /dev/null > statuswire-new.db &&
  mv statuswire-new.db "statuswire-$(date +%F).db"
```

A backup that fails says why and leaves the last good file as it was. It needs free space in the volume for one more copy of the database while it runs.

Restore, with the name of your own file:

```bash
docker compose stop feeds
docker compose run --rm -T feeds node --no-warnings src/node.ts restore < statuswire-2026-01-31.db
docker compose up -d
```

The restore checks the file first. It changes nothing if the file is not a backup, or if the feed service is still running. Do not copy a file into the volume yourself: what the old database left there would break it.

The database it replaced is kept in the volume as `feeds.db.before-restore`. It takes as much space as that database did. The next restore renames it to `feeds.db.before-restore.1`, and so on. None deletes it. To go back to it, use this as the second command above:

```bash
docker compose run --rm feeds sh -c "node --no-warnings src/node.ts restore < /data/feeds.db.before-restore" < /dev/null
```

To delete it (each numbered copy, `.1`, `.2` and so on, needs its own delete):

```bash
docker compose exec -T feeds rm /data/feeds.db.before-restore < /dev/null
```

Saved webhook addresses are encrypted in the backup with `ALERTS_KEY`. Keep that key too, in another place.

## Update it

```bash
docker compose pull && docker compose up -d
```

Your data stays, and the feed service brings its database up to date when it starts. The images follow the newest 0.x release. A release that needs you to do something gets a new first number, which this does not move to.

To stay on one version, name it in `.env`, for example `WALL_VERSION=0.1.0` and `FEEDS_VERSION=0.1.0`.

## Stop it or remove it

Stop it. The data stays:

```bash
docker compose down
```

Remove everything, the data and the images too:

```bash
docker compose down -v --rmi all
```

## Move from the older two-port setup

The older setup was built from two folders and used two ports, 3080 and 3081. Its data is in the same volume, so it carries over.

1. In the old `statuswire` folder, make a backup:

   ```bash
   docker compose exec -T feeds node --no-warnings src/node.ts backup /data/before-move.db < /dev/null
   docker compose cp feeds:/data/before-move.db .
   ```

2. Stop it with `docker compose down`. Do not add `-v`, which deletes the data.
3. In a new folder, get the new `compose.yaml` and copy your `.env` next to it.
4. In `.env`, set `WALL_URL` to the address people open the wall at. It takes the place of `ALERTS_APP_URL`, `ALERTS_LOGO_URL` and `FEEDS_PUBLIC_URL`. Those and `FEEDS_PORT` are no longer read. Keep `ALERTS_KEY` as it is.
5. Run `docker compose up -d`.

If your feed service had an address of its own, badges and MCP apps may still use it. Have your proxy pass it to the new place. In a Caddyfile:

```
feeds.example.com {
	rewrite * /feeds{uri}
	reverse_proxy 127.0.0.1:3080 {
		header_up X-Real-IP {remote_host}
	}
}
```

## The wall alone

The same image runs without a feed service. Each visitor's browser then reads the vendors directly, and the wall fetches the pages that refuse browsers. There are no badges, logos, map or alerts.

```bash
docker run -d --name statuswire \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  ghcr.io/boffti/statuswire:0
```

Open <http://localhost:3000>. Only your machine can reach it. Behind a proxy, add `-e WALL_URL=https://status.example.com -e RELAY_CLIENT_IP_HEADER=x-real-ip` before the image's name.

To stop it, run `docker stop statuswire`. To update it, run the lines below, then the `docker run` command again:

```bash
docker pull ghcr.io/boffti/statuswire:0
docker rm -f statuswire
```

## Build it from source

You need git as well. The first build takes a few minutes.

```bash
git clone https://github.com/boffti/statuswire.git
git clone https://github.com/boffti/statuswire-feeds.git
cd statuswire
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

The build downloads npm packages, and the Geist fonts from Google Fonts. Next.js telemetry is off in the build and in the image.

## What runs where

- `wall`: the dashboard, on a Next.js server. It runs as a non-root user on a read-only file system. It passes `/feeds` on to the feed service, and fetches pages that refuse browsers.
- `feeds`: the feed service on Node 24. It runs as a non-root user and writes only to the `feeds-data` volume. To run it without the wall, see [its own guide](https://github.com/boffti/statuswire-feeds/blob/main/docs/run-your-own.md#in-docker).

What each one sends and keeps: [TRUST.md](../TRUST.md) here, and [TRUST.md in statuswire-feeds](https://github.com/boffti/statuswire-feeds/blob/main/TRUST.md).
