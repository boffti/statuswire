<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/statuswire-horizontal-dark.svg">
  <img alt="statuswire" src="docs/statuswire-horizontal-light.svg" height="64">
</picture>

### Every vendor's status page on one wall

Free, open source and self-hostable. No login, no pricing page, no paid tier.

[![License: MIT](https://img.shields.io/badge/license-MIT-34c77b?style=flat-square)](LICENSE)
![969 vendors](https://img.shields.io/badge/vendors-969-34c77b?style=flat-square)
![No login](https://img.shields.io/badge/login-none-34c77b?style=flat-square)
![Next.js 16](https://img.shields.io/badge/Next.js-16-171717?style=flat-square&logo=nextdotjs)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-171717?style=flat-square)

[Quick start](#quick-start) · [Features](#features) · [Add a vendor](#add-a-vendor) · [Architecture](#architecture) · [Trust](TRUST.md)

<br />

<img src="docs/wall.png" alt="The statuswire wall showing an open OpenAI incident above tiles for Claude, Cloudflare, GitHub, Slack and Vercel" width="100%" />

</div>

<br />

## Why

Your team depends on a few dozen outside services. When something breaks, the first question is "is it us or them?", and answering it means opening a dozen status pages.

Tools that put those pages in one place exist, and paid plans from IsDown and StatusGator cost $27 to $274 a month. statuswire does the same job for free. Pick your vendors, put the wall on a spare monitor, and read the answer from across the room.

## Features

<table>
<tr>
<td width="50%" valign="top">

**A wall built for a spare monitor**

Fills the screen with no scrolling at any size. Open incidents rise to the top as large cards. Full-screen mode hides everything but the status. Wall mode (`?wall`) shows only the tiles, scales every word up with the screen and keeps the screen awake; [docs/wall-on-a-tv.md](docs/wall-on-a-tv.md) covers putting it on a TV. "Copy embed code" puts a read-only wall inside another page, and "Copy badge" in a service's detail copies a Markdown status badge for a README.

</td>
<td width="50%" valign="top">

**969 vendors, each one checked**

Every entry in the catalogue was verified to return a working feed. Search by name, browse by category, or paste any RSS or Atom status feed of your own.

</td>
</tr>
<tr>
<td valign="top">

**Component health, not only incidents**

For most vendors the tile shows which parts are affected: "39 of 479 parts affected", with the names. A quiet vendor shows its record instead: days quiet, last incident, how long it usually takes. For the first hour after an incident closes, the tile says how long ago it was resolved and how long it took. An incident left open for more than three days is marked long-running: it stays on an ordinary tile with a red label, is listed apart in the side panel, draws as a thin red line on the timelines, and is not counted in the header.

When services on a wall open incidents within an hour of each other and at least two of them name the same provider in their own incident text (Cloudflare, an AWS region, Azure, Google Cloud, Fastly, Akamai or Okta), the wall says so. If that provider is on the wall with an open incident, its card shows "Named by", a stack of logos and a count: every other service with an open incident that names it, on the wall or anywhere in the catalogue. Services not on the wall come from the feed service's snapshot the wall already reads, which has incident titles only, so a service that names the provider only in an update is not counted; a wall without a feed service counts its own services only. Otherwise those services share one card under the provider's name and logo, with the line "5 of your services name Cloudflare in incidents that started within 42 minutes of each other" and one row per service. Only services whose own incident text names the provider join it; a service with an incident in the same hour that names nothing keeps its own card. Hovering the logos lists each service and its incident title. It reports what the vendors wrote and when; it does not say what caused what. It reads nothing new: only the incidents already on the wall.

Incident cards keep a compact height and wrap onto more rows when there are many; past 60% of the screen they scroll.

</td>
<td valign="top">

**Seven days on one line**

A shared timeline lays every vendor's incidents on one track, so you can see when several went down together.

</td>
</tr>
<tr>
<td valign="top">

**No account, no tracking**

Your vendor list lives in your browser. There is nothing to sign up for, and no server keeps the list, unless you set up an alert: the feed service then keeps the services it covers. Accounts are optional: a copy you host can [turn them on](docs/self-host-accounts.md), and sign-up on the hosted wall is closed. "Get view link" copies a link that shows your wall to someone else, read-only. The list of services is in the link itself, after the `#`, which browsers never send to a server. The hosted copies count page views, with no cookies; a copy you build yourself counts nothing.

</td>
<td valign="top">

**The vendor's own words**

Each incident shows the latest update as the vendor wrote it, its stage (investigating, identified, monitoring, resolved) and how long since they last posted. The stages stay on the tile, ending on resolved, for an hour after it closes.

</td>
</tr>
</table>

## Quick start

You need Node.js 24 and pnpm.

```bash
git clone https://github.com/boffti/statuswire.git
cd statuswire
pnpm install
pnpm dev
```

Open http://localhost:3500. The wall starts with six popular vendors; open **Catalog** to choose your own.

For a production build:

```bash
pnpm build
pnpm start
```

`pnpm start` prints a warning about `output: standalone` and serves the wall all the same. The build also writes the self-contained server that the Docker image runs.

To run the wall with your own feed service on one machine, with Docker Compose and nothing sent to the hosted service, see [docs/self-host.md](docs/self-host.md). The wall alone in Docker: [docs/docker.md](docs/docker.md).

To host the wall on a server with no Node process, run `pnpm build:static`. It writes the wall as plain files into `out/`. That build has no relay, so a pasted custom feed that refuses browsers shows as could not be read.

`pnpm deploy:wall` deploys this project's hosted wall to Cloudflare from `wrangler.jsonc`. It builds with the hosted feed service, with accounts on and sign-up closed, applies the database migrations, and deploys `out/` as Workers static assets with the accounts Worker (`server/worker.ts`) answering `/api/*` only; it stops if a step fails, and before anything if `wrangler.jsonc` still has the placeholder database id. Wrangler comes with `pnpm install` and asks you to sign in the first time. The Worker name, domain, database and sender in `wrangler.jsonc` are this project's own. For a copy of your own with accounts, use `server/wrangler.jsonc` ([docs/self-host-accounts.md](docs/self-host-accounts.md)). For one without accounts, remove `main`, `compatibility_flags`, `run_worker_first`, `d1_databases`, `ratelimits`, `vars` and `observability` from `wrangler.jsonc`, put in your own name and domain, then run `pnpm build:static` and `pnpm exec wrangler deploy`. `public/_headers` sets the security headers Cloudflare sends with each file. Every page is sent with `X-Frame-Options: DENY`, except `/embed`, which is sent with `Content-Security-Policy: frame-ancestors *` so other sites can frame it. Any static host works with the `out/` folder; one that does not read `_headers` sends those headers only if you set them there. The landing page deploys the same way with `pnpm deploy:site`, from `site/wrangler.jsonc` and `site/public/_headers`, to statuswire.foo.

This repo's own hosted wall and landing page are deployed by `.github/workflows/ci.yml` after the checks pass on a push to `main`. It deploys only when the repo's `production` environment holds `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; without them, as on a fork, the deploy jobs do nothing. [docs/deploy.md](docs/deploy.md) covers database changes, rolling back and restoring.

### Settings

`WALL_URL` is the address the wall is served from, used in the link preview that chat apps show for a shared link (`og:url` and the preview picture, `public/og.png`). It defaults to `https://app.statuswire.foo` (in the Docker image, `http://localhost:3000`) and is read at build time. Every link gets the same preview: the wall in a view link sits after the `#`, which is never sent to a server.

`NEXT_PUBLIC_FEEDS_URL` is the address of a feed service the wall paints from first. It is empty by default, and the wall then reads every vendor from the browser. Set it to your own feed service, or to the hosted one at `https://feeds.statuswire.foo`. It is read at build time. The header says "Live" while the feed service is fresh. When it is more than 5 minutes old or cannot be reached, the header says so and the wall reads each vendor's own page instead. When the browser is offline, the wall keeps what it last read and says when that was.

When it is set, the dashboard asks it for five kinds of data:

- `GET <address>/v1/current.json`: the current state of every vendor.
- `GET <address>/v1/vendors/<id>.json`: one vendor's last 30 days, for a catalogue vendor whose status page refuses to be read by a browser, or failed to be read just now. Never for a pasted custom feed. This tells the feed service that the vendor is on your wall.
- `GET <address>/v1/dependencies.json`: which vendors name a cloud or network provider. At most once per page load, and only when the wall could show it.
- `GET <address>/v1/health.json`: how well it reads each vendor's page, for the Feed health page (`/health`). Without a feed service that page says there is no record to show.
- `GET <address>/v1/graph.json`: which vendors list which others as a provider, for the Map page (`/map`). The page says so when it cannot be read.

It also asks for the logos of the services on your wall, one by one, and the Alerts page uses `/v1/alerts`. [TRUST.md](TRUST.md#what-it-sends-and-to-where) says when each request is made and what it tells the feed service.

In the static build, a catalogue vendor that refuses browsers is read from the feed service when one is set.

`NEXT_PUBLIC_CF_ANALYTICS_TOKEN` and `NEXT_PUBLIC_GOATCOUNTER_URL` turn on page-view counting, with Cloudflare Web Analytics and GoatCounter. Both are empty by default, and a build without them has no analytics script and sends nothing. Each one works without the other. The first is a site token from the Cloudflare dashboard, under **Web Analytics** > **Add a site** > **Manage site**. The second is a GoatCounter count address, such as `https://<code>.goatcounter.com/count`; anything other than an `https` address is ignored. Both are read at build time, by the wall and by the landing page. The wall's `/embed` page loads neither, even when they are set. Each site has its own values, so set them on the command line for each deploy:

```bash
NEXT_PUBLIC_CF_ANALYTICS_TOKEN=<wall token> NEXT_PUBLIC_GOATCOUNTER_URL=<wall count address> pnpm deploy:wall
NEXT_PUBLIC_CF_ANALYTICS_TOKEN=<site token> NEXT_PUBLIC_GOATCOUNTER_URL=<site count address> pnpm deploy:site
```

[TRUST.md](TRUST.md#page-views-on-the-hosted-sites) says what each one collects.

## Alerts

The Alerts page (`/alerts`, or the bell on the wall) posts one message to Slack, Discord or any HTTPS webhook when a vendor you pick opens, updates or resolves an incident. It needs no account. Pick a wall, untick any services you do not want, then press **Add to Slack** or **Add to Discord** and choose a channel on their own page, or paste a webhook address. The feed service sends a test message first and keeps the alert only if it arrives. A pasted address that is not Slack or Discord gets signed JSON (Standard Webhooks), with a `whsec_` secret shown once.

Each alert's key is kept in this browser. The page lists them with their last message, any pause and why, and offers Send test, Match this wall (when the wall's services have changed) and Delete. Every alert message ends with a stop link that works from any browser.

Alerts are sent by the feed service, so the page needs `NEXT_PUBLIC_FEEDS_URL`. Without it, or when that feed service has alerts off, the page says so and shows no form. Add to Slack and Add to Discord appear only when the feed service has its own Slack or Discord app set up, with the app's redirect address set to this dashboard's `/alerts`. [TRUST.md](TRUST.md) says what the page stores and sends.

## How it works

statuswire reads the feeds vendors already publish. It does not scrape pages or guess at outages from user reports.

```mermaid
flowchart LR
    V[Vendor status pages] -->|RSS, Atom, JSON| B[Your browser]
    V -->|feeds that block browsers, server build only| R[Relay route]
    R --> B
    B --> W[The wall]
    L[(Browser storage)] -->|your vendor list| B
```

- **Feeds** give the incident history. Most are read directly by the browser.
- **The relay** (`/api/feed`) fetches the feeds that refuse cross-site requests. It stores nothing. It exists only in the server build, not in `pnpm build:static`.
- **Component health** comes from the vendor's summary file, where they publish one.

## Add a vendor

The catalogue is built by a script, so adding a vendor is one line.

1. Add a row to [`scripts/candidates.csv`](scripts/candidates.csv): `Name,domain.com,Category`. Add the status host as a fourth column if it is not `status.<domain>`. Where the feed sits at an address the finder cannot guess, give the feed's full address as the fourth column instead, and the status page's address as a fifth if it is somewhere else.
2. Run the finder. It locates the feed, checks that it answers, and rewrites `lib/catalog.json`:

   ```bash
   node scripts/build-catalog.mjs
   ```

3. Give each new vendor the next free number in [`lib/numbers.json`](lib/numbers.json). View links hold these numbers, so a number is never changed or given to another vendor, and a removed vendor keeps its line. `pnpm check` fails if a catalogue vendor has no number.
4. Open a pull request with the three files. The hosted reader in [statuswire-feeds](https://github.com/boffti/statuswire-feeds) keeps its own copy of `lib/catalog.json`, so copy the new `lib/catalog.json` and `lib/numbers.json` there in a pull request of its own. Its copy of `lib/numbers.json` is the one that counts, and `pnpm check` here compares the two when that repo sits next to this one.

5. In statuswire-feeds, run `pnpm logos` to collect the new vendor's logo (it reads only vendors that have none yet), look at the new file in `logos/`, and add `logos/` and `lib/logos.json` to that pull request. A vendor it finds nothing for shows letters on the wall. The vendor needs a profile there too: [its CONTRIBUTING.md](https://github.com/boffti/statuswire-feeds/blob/main/CONTRIBUTING.md#add-a-vendor) has every step.

To check a few rows without rewriting anything, name them: `node scripts/build-catalog.mjs "Name" "Other name"`.

Vendors that the finder could not match are listed in `scripts/catalog-report.txt` after each run, in three groups: status.io pages with a feed that `robots.txt` forbids and the page does not link, Statuspage pages with feeds switched off that still publish a JSON summary, and the rest.

The finder follows each site's `robots.txt`, with one exception: an address the vendor itself documents or links for machine reading, such as a Statuspage site's `/api/v2/` JSON or the RSS feed a status.io page links. See [How vendor pages are read](TRUST.md#how-vendor-pages-are-read).

## Architecture

There are two repos: this dashboard, and [statuswire-feeds](https://github.com/boffti/statuswire-feeds), a service that reads every vendor once a minute and publishes the result for everyone. The dashboard reads each vendor from the browser.

`site/` is the project's own landing page, at statuswire.foo. It is a second Next.js app that reuses the dashboard's components, and it is not needed to run statuswire.

## Contributing

Pull requests are welcome, and a new vendor is the easiest place to start. [CONTRIBUTING.md](CONTRIBUTING.md) says how to run the project and what to check first.

## License

[MIT](LICENSE) covers this project's code. Use it, fork it, host it for your company. Code copied from other projects keeps its own licence: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The licence does not cover vendor names, logos, or text quoted from their status pages. Those belong to their owners. Showing them here does not mean a vendor endorses statuswire, and statuswire is not affiliated with any of them. Each logo is the icon the vendor's own website gives browsers, collected into [statuswire-feeds](https://github.com/boffti/statuswire-feeds#logos) and shown only to say which service is which. If something here is yours and you want it changed or removed, [open an issue](https://github.com/boffti/statuswire/issues/new/choose).
