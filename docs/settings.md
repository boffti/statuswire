# Settings

For the wall with its own feed service, the settings are in [self-host.md](self-host.md#settings). Each of them reaches the containers through `compose.yaml`.

## When the wall starts

The Docker image and `pnpm start` read these each time they start.

| Setting | Without it | What it is |
| --- | --- | --- |
| `WALL_URL` | Link previews name no address and have no picture | The address people open the wall at |
| `FEEDS_URL` | No feed service: the wall reads every vendor from the browser | The address of a feed service the wall's server can reach, such as `http://feeds:8787`. Browsers get it at `/feeds` under the wall's own address |
| `RELAY_CLIENT_IP_HEADER` | Limits count all visitors as one behind a proxy | The header your reverse proxy sets to the visitor's address |

## When the wall is built

These are fixed in the pages. Set them on the command line or in the environment, then build again.

| Setting | Without it | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_FEEDS_URL` | `FEEDS_URL` decides, or there is no feed service | The public address of a feed service, which browsers read directly |
| `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` | No Cloudflare script | A Cloudflare Web Analytics site token |
| `NEXT_PUBLIC_GOATCOUNTER_URL` | No GoatCounter script | A GoatCounter count address |
| `WALL_URL` | `https://app.statuswire.foo` | The address people open the wall at. Read at this point only by `pnpm build:static`, which has no server |

## The wall's address

`WALL_URL` is used in the link preview that chat apps show for a shared link (`og:url` and the preview picture, `public/og.png`). Every link gets the same preview: the wall in a view link sits after the `#`, which is never sent to a server.

## A feed service

The wall paints from a feed service first when it has one, through `FEEDS_URL` or `NEXT_PUBLIC_FEEDS_URL`. Set the second to your own, or to the hosted one at `https://feeds.statuswire.foo`.

The header says "Live" while the feed service is fresh. When it is more than 10 minutes old or cannot be reached, the header says so and the wall reads each vendor's own page instead. When the browser is offline, the wall keeps what it last read and says when that was.

The dashboard asks it for five kinds of data:

- `GET <address>/v1/current.json`: the current state of every vendor.
- `GET <address>/v1/vendors/<id>.json`: one vendor's last 30 days, for a catalogue vendor whose status page refuses to be read by a browser, or failed to be read just now. Never for a pasted custom feed. This tells the feed service that the vendor is on your wall.
- `GET <address>/v1/dependencies.json`: which vendors name a cloud or network provider. At most once per page load, and only when the wall could show it.
- `GET <address>/v1/health.json`: how well it reads each vendor's page, for the Feed health page (`/health`). Without a feed service that page says there is no record to show.
- `GET <address>/v1/graph.json`: which vendors list which others as a provider, for the Map page (`/map`). The page says so when it cannot be read.

It also asks for the logos of the services on your wall, one by one, and the [Alerts page](alerts.md) uses `/v1/alerts`. [TRUST.md](../TRUST.md#what-it-sends-and-to-where) says when each request is made and what it tells the feed service.

In the static build, a catalogue vendor that refuses browsers is read from the feed service when one is set.

## Page views

`NEXT_PUBLIC_CF_ANALYTICS_TOKEN` and `NEXT_PUBLIC_GOATCOUNTER_URL` turn on page-view counting. Both are empty by default, and a build without them has no analytics script and sends nothing. Each works without the other.

- The first is a site token from the Cloudflare dashboard, under **Web Analytics** > **Add a site** > **Manage site**.
- The second is a GoatCounter count address, such as `https://<code>.goatcounter.com/count`. Anything other than an `https` address is ignored.

The wall and the landing page both read them. The wall's `/embed` page loads neither, even when they are set. Each site has its own values, so set them on the command line for each deploy:

```bash
NEXT_PUBLIC_CF_ANALYTICS_TOKEN=<wall token> NEXT_PUBLIC_GOATCOUNTER_URL=<wall count address> pnpm deploy:wall
NEXT_PUBLIC_CF_ANALYTICS_TOKEN=<site token> NEXT_PUBLIC_GOATCOUNTER_URL=<site count address> pnpm deploy:site
```

[TRUST.md](../TRUST.md#page-views-on-the-hosted-sites) says what each one collects.
