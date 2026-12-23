# Settings

These are read when the wall is built. Set them on the command line or in the environment, then build again. For Docker, see [docker.md](docker.md); for the wall with its own feed service, [self-host.md](self-host.md).

| Setting | Without it | What it is |
| --- | --- | --- |
| `WALL_URL` | `https://app.statuswire.foo` (in the Docker image, `http://localhost:3000`) | The address the wall is served from |
| `NEXT_PUBLIC_FEEDS_URL` | The wall reads every vendor from the browser | The address of a feed service |
| `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` | No Cloudflare script | A Cloudflare Web Analytics site token |
| `NEXT_PUBLIC_GOATCOUNTER_URL` | No GoatCounter script | A GoatCounter count address |

## The wall's address

`WALL_URL` is used in the link preview that chat apps show for a shared link (`og:url` and the preview picture, `public/og.png`). Every link gets the same preview: the wall in a view link sits after the `#`, which is never sent to a server.

## A feed service

`NEXT_PUBLIC_FEEDS_URL` is the address of a feed service the wall paints from first. Set it to your own, or to the hosted one at `https://feeds.statuswire.foo`.

The header says "Live" while the feed service is fresh. When it is more than 5 minutes old or cannot be reached, the header says so and the wall reads each vendor's own page instead. When the browser is offline, the wall keeps what it last read and says when that was.

When it is set, the dashboard asks it for five kinds of data:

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
