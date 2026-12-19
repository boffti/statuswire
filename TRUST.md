# Trust

This page says what the statuswire dashboard reads, stores and sends. It is for the person who has to approve it.

It describes only what the code in this repo does. If the code and this page disagree, the code is right and the page has a bug. Please open an issue.

The service that reads vendors on a server is a separate repo, [statuswire-feeds](https://github.com/boffti/statuswire-feeds), with [its own facts](https://github.com/boffti/statuswire-feeds/blob/main/TRUST.md).

## The rules

These hold for both repos.

1. **Read-only.** statuswire never changes anything in a vendor account or tenant.
2. **One permission per integration**, named in plain words before it is granted.
3. **Show before acting.** Anything statuswire is about to do for you is shown to you first.
4. **Never read secret values.** Where a secret lives, statuswire records the name of the setting that holds it, never the value.
5. **Every setup ends with a test event**, so you know it works before you rely on it.
6. **No hidden traffic.** Every connection is listed on this page. A self-hosted install sends nothing to the project unless you chose the hosted feed.
7. **The hosted wall has no accounts.** A wall lives in your browser.
8. **Everything is in the public repos under MIT**, including what runs the hosted version.

## What it reads

- **Vendor status pages.** For each vendor on your wall, your browser asks the vendor's own status page for its public feed or data file, and reads it again about every two minutes while the page is open.
- **Your wall settings**, from your browser's own storage.

The dashboard has no login and takes no credentials.

## How vendor pages are read

These rules hold for both repos.

- **It says who it is.** The relay and the feed service send `user-agent: statuswire/0.1 (+status feed reader)`. On the wall, your own browser makes the request as itself. No request poses as a browser, and none goes through a proxy.
- **It reads at a polite pace.** An open wall reads each vendor about every two minutes. The feed service reads a quiet vendor every four minutes, and one with an open incident every minute.
- **It stops at any check for people.** statuswire does not get past a bot check, a CAPTCHA or a sign-in. A page that answers with one is shown as not read.
- **It follows `robots.txt`.** The catalogue finder, `scripts/build-catalog.mjs`, checks each address against the site's `robots.txt` before it adds it. An address that `robots.txt` disallows is left out, and so is every address on a site that disallows everything.
- **One exception.** An address that `robots.txt` disallows may be read when the vendor itself documents or links it for machine reading. There are two cases:
  - Atlassian Statuspage documents the JSON files at `/api/v2/` on each Statuspage site's own `/api` page. Those sites' `robots.txt` says `Disallow: /api/`.
  - A status.io page links its own RSS feed, at `/pages/<id>/rss`, for feed readers. Those pages' `robots.txt` says `Disallow: /pages/*`. The finder takes that feed only when the page itself links it.

  These two are the only cases. The finder's allowance for them is one function, `vendorDocumented` in `scripts/documented.mjs`.

## What it stores

Everything is in your browser's `localStorage`, on your device. The code sets no cookies, and the server stores nothing about you.

| Key | What it holds |
| --- | --- |
| `statuswire:v1` | The vendors on your wall, any custom feeds you pasted, hidden parts and your order |
| `statuswire:theme` | Light or dark, if you chose |
| `statuswire:rail` | Whether the side rail is open |
| `statuswire:notify` | Whether you turned on browser notifications |
| `statuswire:seen` | The time you last had the wall open |

None of these expire. They go away when you clear the site's data.

**View links.** "Get view link" in the menu copies the wall's address with `#w=` and a short code after it. The code holds the permanent numbers ([`lib/numbers.json`](lib/numbers.json)) of the catalogue services on your wall and nothing else: no pasted feeds, order, hidden parts or settings. Browsers do not send the part of an address after `#` to any server, and the dashboard's code does not send it anywhere. Opening a view link shows that wall read-only, and does not read or change `statuswire:v1`.

**Wall mode.** Wall mode is the `?wall` flag in the page's address and is not saved anywhere. While it is on, the page asks the browser to keep the screen awake (the Screen Wake Lock API), which sends nothing.

**Embedded walls.** "Copy embed code" copies an `<iframe>` pointing at `/embed#w=<code>`, with the same code a view link has. The embedded wall shows only that view link, read-only, and does not read or change `statuswire:v1`; with no valid code it shows a message and nothing else. `/embed` is the only address other sites may frame: every other page is sent with `X-Frame-Options: DENY` (`public/_headers`), so the editable wall cannot be shown inside another site. Anyone who opens a page with an embedded wall has their browser load it from the wall's host, which sees their IP address and browser details like any web request, and usually the address of the page showing the embed (the Referer header, often only its domain), so the wall's host can learn which sites embed it. The embedded wall then makes the same connections as any wall (the table below). The embedded wall loads no analytics script, so it sends no page view to Cloudflare or GoatCounter. statuswire's code stores nothing about them. The tool you paste embed code into keeps the whole link, code included, and may pass it to services it uses ([docs/embed-anywhere.md](docs/embed-anywhere.md)).

**Badges.** "Copy badge" in a service's detail copies Markdown for an image at the feed service, `<feed service>/v1/badge/<id>.svg`. The dashboard makes no request for it. Wherever that Markdown is shown, the image is loaded from the feed service, which sees that request's IP address like any web request. It is shown only on a copy built with `NEXT_PUBLIC_FEEDS_URL`, and only for catalogue services.

On a copy built with `NEXT_PUBLIC_GOATCOUNTER_URL`, GoatCounter's script can also set `skipgc`, but only if you open a page whose address ends in `#toggle-goatcounter`. It stops GoatCounter counting your visits in that browser, and opening that address again removes it.

Browser notifications are drawn by your browser from what is already on the page. Nothing is sent to a push service.

## What it sends, and to where

| Connection | Goes to | What it carries |
| --- | --- | --- |
| The page itself | The host that serves the dashboard | Normal web requests: your IP address and browser details. Fonts come from this same host. |
| Vendor feeds | Each vendor's own status page, straight from your browser | A plain GET request. The vendor sees your IP address and browser details. |
| The relay, `/api/feed`, only in the server build | The host that serves the dashboard | The full address of a feed, in the request's query string. Used when a vendor's page refuses to be read by a browser, and for a custom feed your browser could not read directly. The server fetches it and passes the answer back. For a custom feed this means the address you pasted reaches whoever runs that host, even an internal address: the relay refuses to fetch private and internal addresses, but it still receives them. The relay code writes no log, but the host's own access logs, and any proxy in front of it, can record the address. The static build, which the hosted wall uses, has no relay and sends nothing here. |
| A feed service, only if `NEXT_PUBLIC_FEEDS_URL` was set when the dashboard was built | The address that was set | Two kinds of GET request. One asks for the state of every vendor in the catalogue, when the wall loads and on each refresh. The other asks for one vendor's last 30 days, for a catalogue vendor whose page refuses browsers or could not be read just now, and the vendor id is sent in its address. A pasted custom feed is never sent. The first request does not say which services are on your wall. The second request does tell that host that this vendor is on your wall. That host sees your IP address and browser details. Nothing sets it for you: `pnpm build`, `pnpm build:static` and the Dockerfile leave it empty unless you pass it. `pnpm deploy:wall`, the project's own deploy of the hosted wall, sets it to `feeds.statuswire.foo`. The landing page in `site/` always reads `feeds.statuswire.foo`; it is the project's own page and is not needed to run a wall. |
| Link previews, not made by the dashboard's code | The host that serves the dashboard | When a wall link is pasted into a chat app, that app may fetch the page and its preview picture, `/og.png`, from this host. Every link has the same preview. The wall in a view link sits after the `#`, which is not part of that request. |
| Vendor logos, only if `NEXT_PUBLIC_FEEDS_URL` was set when the dashboard was built | The feed service at that address, `/v1/logo/<id>` | One GET request per catalogue service on your wall, with its catalogue id in the address, so that host learns which catalogue services are on your wall. It sees your IP address and browser details. A custom feed gets no logo request and shows letters instead, so its address is never sent. A build without a feed service asks for no logos and shows letters for every service. No third-party icon service is contacted. |
| Cloudflare Web Analytics, only if `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` was set when it was built | The script from `static.cloudflareinsights.com`, the page view to `cloudflareinsights.com` | One page view with load timings. See [Page views on the hosted sites](#page-views-on-the-hosted-sites). |
| GoatCounter, only if `NEXT_PUBLIC_GOATCOUNTER_URL` was set when it was built | The script from `gc.zgo.at`, the page view to the address that was set | One page view. See [Page views on the hosted sites](#page-views-on-the-hosted-sites). |

Every outside address written in the source is listed in [`outbound.json`](outbound.json) with what it is for. `pnpm check` fails if the source names an address that is not on that list, so a new connection cannot be added without changing the list.

To see for yourself, open your browser's developer tools, go to the Network tab and reload. The table above should be everything you see.

## Page views on the hosted sites

The hosted wall (app.statuswire.foo) and the landing page (statuswire.foo) count page views with [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/) and [GoatCounter](https://www.goatcounter.com/). Each is switched on at build time by its own variable, and both pages use the same code for it, `components/analytics.ts`. A build without the variables has no analytics script in its pages and sends nothing to either service. A copy you build yourself counts nothing unless you set them. The embedded wall, `/embed`, loads neither script even when they are set: it sits on someone else's site, and their visitors are not counted.

Neither one is told which services are on your wall. Both see your IP address and browser details, as any web request does.

**Cloudflare Web Analytics**, with `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`. The browser loads `beacon.min.js` from `static.cloudflareinsights.com` and posts to `cloudflareinsights.com/cdn-cgi/rum`. Per Cloudflare's docs, it sends the page address, the referring page, page-load and Core Web Vitals timings, and memory use, and Cloudflare reports page views and visits by country, browser, operating system and device type. It sets no cookies and uses no `localStorage` or `sessionStorage`. Cloudflare says it drops the IP address at the nearest data centre and does not store it. ([Data collected](https://developers.cloudflare.com/speed/observatory/rum-beacon/), [Dimensions](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/))

**GoatCounter**, with `NEXT_PUBLIC_GOATCOUNTER_URL`, the count address of a GoatCounter site. The browser loads `count.js` from `gc.zgo.at` and sends a page view to that address. Its script sends the page path and query string, the referring page, the screen width and whether the browser looks automated. The page title is sent empty, because the wall's tab title names any service with an open incident. Per GoatCounter's docs, it stores counts per hour or day rather than a row for each page view, keeps browser, system, country, language and screen width each in a separate count, holds IP address and browser details in memory for up to 8 hours to tell repeat visits apart, and never writes them to disk. It sets no cookies. ([Privacy policy](https://www.goatcounter.com/help/privacy), [Sessions and visitors](https://www.goatcounter.com/help/sessions))

GoatCounter's FAQ says it ignores Do Not Track. Cloudflare's docs do not say either way.

## When you build it yourself

These are done by tools, not by statuswire's code.

- `pnpm install` downloads packages from the npm registry.
- `next build` downloads the font files from Google Fonts once and bundles them. Your visitors' browsers do not contact Google. ([Next.js docs](https://nextjs.org/docs/app/api-reference/components/font))
- `next dev` and `next build` send anonymous usage data to the Next.js project unless you set `NEXT_TELEMETRY_DISABLED=1`. ([Next.js telemetry](https://nextjs.org/telemetry)) The Dockerfile, the release workflow, `pnpm deploy:wall` and `pnpm deploy:site` set it. `pnpm dev`, `pnpm build`, `pnpm build:static` and `pnpm site:build` do not: set it yourself, or run `pnpm exec next telemetry disable` once.
- `pnpm deploy:wall` and `pnpm deploy:site` run Wrangler, which sends usage data about each command to Cloudflare unless told not to. Both scripts set `WRANGLER_SEND_METRICS=false`. If you run `wrangler` yourself, set it too. ([Wrangler telemetry](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/telemetry.md)) A deploy would also send Cloudflare the names and versions of this project's npm packages; both `wrangler.jsonc` files turn that off (`dependencies_instrumentation`). ([Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/))

## Logs

The hosted wall and the landing page are served as Cloudflare Workers static assets, with no Worker script. Cloudflare's docs say requests served by static assets do not run a Worker and do not write Workers Logs. ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)) Cloudflare still handles each request as the host, as any host does.

## Reporting a problem

See [SECURITY.md](SECURITY.md).
