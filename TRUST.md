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
7. **A wall needs no account.** A wall lives in your browser. Accounts exist only on an install that turns them on ([Owner and Accounts modes](#accounts-owner-and-accounts-modes)). The hosted wall has them on with sign-up closed: it takes no new accounts, and a visitor's browser asks the accounts server nothing unless they press "Sign in".
8. **All the code is in the public repos under MIT**, including what runs the hosted version.

## What it reads

- **Vendor status pages.** For each vendor on your wall, your browser asks the vendor's own status page for its public feed or data file, and reads it again about every two minutes while the page is open. The Walls page reads every vendor on any of your walls once each time it opens, the same way, to show each wall's state; for a vendor where a wall uses only some of its parts, it also reads that status page's component summary and recent incidents (`/api/v2/summary.json` and `/api/v2/incidents.json`), as the wall itself does. The Activity page reads every vendor on the wall it shows once each time it opens or you pick another wall, the same way the wall does, and does not read again while it stays open.
- **Your wall settings**, from your browser's own storage.

In Open mode, the default, the dashboard has no login and takes no credentials.

## How vendor pages are read

These rules hold for both repos.

- **It says who it is.** The relay and the feed service send `user-agent: statuswire/0.1 (+status feed reader)`. On the wall, your own browser makes the request as itself. No request poses as a browser, and none goes through a proxy.
- **It reads at a polite pace.** An open wall reads each vendor about every two minutes. The feed service reads every service every few minutes, and one with an incident every minute.
- **It stops at any check for people.** statuswire does not get past a bot check, a CAPTCHA or a sign-in. A page that answers with one is shown as not read.
- **It follows `robots.txt`.** The catalogue finder, `scripts/build-catalog.mjs`, checks each address against the site's `robots.txt` before it adds it. An address that `robots.txt` disallows is left out, and so is every address on a site that disallows everything.
- **One exception.** An address that `robots.txt` disallows may be read when the vendor itself documents or links it for machine reading. There are two cases:
  - Atlassian Statuspage documents the JSON files at `/api/v2/` on each Statuspage site's own `/api` page. Those sites' `robots.txt` says `Disallow: /api/`.
  - A status.io page links its own RSS feed, at `/pages/<id>/rss`, for feed readers. Those pages' `robots.txt` says `Disallow: /pages/*`. The finder takes that feed only when the page itself links it.

  These two are the only cases. The finder's allowance for them is one function, `vendorDocumented` in `scripts/documented.mjs`.

## What it stores

Everything is in your browser's `localStorage`, on your device. In Open mode the code sets no cookies, and the server stores nothing about you.

| Key | What it holds |
| --- | --- |
| `statuswire:walls` | Your walls: each one's name, vendors, any custom feeds you pasted, hidden parts and order, and which wall the wall page shows |
| `statuswire:v1` | A copy of the wall the wall page shows, kept so an older copy of statuswire still opens it. Before there were several walls, this held your one wall; the first time a newer copy opens, it becomes your first wall |
| `statuswire:theme` | Light or dark, if you chose |
| `statuswire:rail` | Whether the side rail is open |
| `statuswire:sidebar` | Whether the sidebar is open or collapsed, once you have chosen |
| `statuswire:notify` | Whether you turned on browser notifications |
| `statuswire:seen` | The time you last had the wall open |
| `statuswire:used-sign-in` | Owner and Accounts modes with sign-up closed only: `1` once this browser has opened a sign-in, welcome or setup page here, or been signed in. Only then do the sidebar and the wall's header ask the accounts server who is signed in, and show the account parts; without it, "Sign in" is a plain link that sends nothing until you press it. Removed when you sign out or delete your account |
| `statuswire:alerts` | Only if you add an alert on the Alerts page: for each one, its id and manage key, the webhook address's host and last 4 characters, its kind (Slack, Discord or webhook), the channel name when Slack gave one, the vendor ids, and which wall they came from. Not the webhook address itself |

None of these expire. `statuswire:used-sign-in` goes as its row says. They go away when you clear the site's data.

While you use Add to Slack or Add to Discord, `sessionStorage` (this tab only) holds `statuswire:alerts-oauth`: a random state (32 bytes), whether it is Slack or Discord, the vendor ids you ticked and which wall. It is removed when Slack or Discord sends you back, and goes when the tab closes.

In Owner and Accounts modes, while a sign-in code is on its way to you, `sessionStorage` (this tab only) holds `statuswire:code-step`: the email address you typed, when you asked, and which page you were on (sign-in or setup). It is there because phones often load a page again when you come back from the mail app. The code itself is never stored. It is removed when you sign in or press "Use a different email"; after 5 minutes it is used only to fill in the address, and it goes when the tab closes.

**View links.** "Get view link" in the menu copies the wall's address with `#w=` and a short code after it. The code holds the permanent numbers ([`lib/numbers.json`](lib/numbers.json)) of the catalogue services on your wall and, for a service where you chose parts, a 16-bit fingerprint worked out from each chosen part's name. Nothing else: no pasted feeds, order or settings. Fingerprints keep the link short, they do not hide your choice: whoever has the link can match them with the vendor's published parts, which is how the wall it opens knows what to show. Browsers do not send the part of an address after `#` to any server, and the dashboard's code does not send it anywhere. Opening a view link shows that wall read-only, and does not read or change `statuswire:walls` or `statuswire:v1`. A damaged link shows only a message, and does not read them either.

**Wall mode.** Wall mode is the `?wall` flag in the page's address and is not saved anywhere. While it is on, the page asks the browser to keep the screen awake (the Screen Wake Lock API), which sends nothing.

**Embedded walls.** "Copy embed code" copies an `<iframe>` pointing at `/embed#w=<code>`, with the same code a view link has. The embedded wall shows only that view link, read-only, and does not read or change `statuswire:walls` or `statuswire:v1`; with no valid code it shows a message and nothing else. `/embed` is the only address other sites may frame: every other page is sent with `X-Frame-Options: DENY`, so the editable wall cannot be shown inside another site. This is set in `public/_headers` for Cloudflare, `next.config.ts` for the Next.js server (`pnpm start` and the Docker image) and `server/node.ts` for accounts on Node. Another static host sends it only if you set it there. Anyone who opens a page with an embedded wall has their browser load it from the wall's host, which sees their IP address and browser details like any web request, and usually the address of the page showing the embed (the Referer header, often only its domain), so the wall's host can learn which sites embed it. The embedded wall then makes the same connections as any wall (the table below). The embedded wall loads no analytics script, so it sends no page view to Cloudflare or GoatCounter. statuswire's code stores nothing about them. The tool you paste embed code into keeps the whole link, code included, and may pass it to services it uses ([docs/embed-anywhere.md](docs/embed-anywhere.md)).

**Badges.** "Copy badge" in a service's detail copies Markdown for an image at the feed service, `<feed service>/v1/badge/<id>.svg`. The dashboard makes no request for it. Wherever that Markdown is shown, the image is loaded from the feed service, which sees that request's IP address like any web request. It is shown only on a copy with a feed service, and only for catalogue services.

On a copy built with `NEXT_PUBLIC_GOATCOUNTER_URL`, GoatCounter's script can also set `skipgc`, but only if you open a page whose address ends in `#toggle-goatcounter`. It stops GoatCounter counting your visits in that browser, and opening that address again removes it.

Browser notifications are drawn by your browser from what is already on the page. Nothing is sent to a push service.

**Alerts.** The Alerts page adds alerts that the feed service posts to Slack, Discord or any webhook address when a vendor you picked opens, updates or resolves an incident. There is no account: whoever holds an alert's manage key, kept in this browser (`statuswire:alerts`), can see, change and delete it. Every alert message carries a stop link whose key, after the `#`, can only delete. The dashboard itself never sends anything to a webhook address. With no feed service, or one with alerts off, the page says so and offers no form.

## What it sends, and to where

| Connection | Goes to | What it carries |
| --- | --- | --- |
| The page itself | The host that serves the dashboard | Normal web requests: your IP address and browser details. Fonts come from this same host. |
| Vendor feeds | Each vendor's own status page, straight from your browser | A plain GET request. The vendor sees your IP address and browser details. |
| The relay, `/api/feed`, only in the server build | The host that serves the dashboard | The full address of a feed, in the request's query string. Used when a vendor's page refuses to be read by a browser, and for a custom feed your browser could not read directly. The server fetches it and passes the answer back. For a custom feed this means the address you pasted reaches whoever runs that host, even an internal address: the relay refuses to fetch private and internal addresses, but it still receives them. The relay code writes no log, but the host's own access logs, and any proxy in front of it, can record the address. The static build, which the hosted wall uses, has no relay and sends nothing here. |
| A feed service, only if this copy has one ([how it is set](#the-feed-service-behind-the-wall)) | Its address | Five kinds of GET request. One asks for the state of every vendor in the catalogue, when the wall loads and on each refresh, and when the Walls page, the Activity page or the Map page opens. Another asks for one vendor's last 30 days, for a catalogue vendor whose page refuses browsers or could not be read just now, on the wall or on the Activity page, and the vendor id is sent in its address. The third, `/v1/health.json`, asks how well every vendor's page is being read, once when the Feed health page opens. The fourth, `/v1/dependencies.json`, asks for the whole map of which catalogue vendors list a cloud or network provider (AWS, Azure, Google Cloud, Cloudflare, Fastly, Akamai), at most once per page load, and only when the wall could show it: a provider has its own incident card, or at least three companies' open incidents name the same provider. The fifth, `/v1/graph.json`, asks for the whole map of which catalogue vendors list which others, once when the Map page opens. A pasted custom feed is never sent. The first, third, fourth and fifth requests do not say which services are on your wall. The second request does tell that host that this vendor is on your wall. That host sees your IP address and browser details. Nothing sets it for you: `pnpm build`, `pnpm build:static` and the Dockerfile leave it empty unless you pass it. `pnpm deploy:wall`, the project's own deploy of the hosted wall, sets it to `feeds.statuswire.foo`. The landing page in `site/` always reads `feeds.statuswire.foo`; it is the project's own page and is not needed to run a wall. |
| Alerts, only on the Alerts page, and only if this copy has a feed service | The feed service at that address, `/v1/alerts` | Opening the page asks whether alerts are on and which of Add to Slack and Add to Discord it offers, then asks for the state of each alert kept in this browser, with its manage key in the `Authorization` header. Adding an alert sends the vendor ids you ticked and either the webhook address you pasted or the one-time code Slack or Discord gave back. Send test, Match this wall and Delete send that alert's id and manage key, and Match this wall the vendor ids. A stop link (`/alerts#stop=…`, in every alert message) sends a delete with the stop key from the link, after you confirm. What the feed service does with these is in [its own facts](https://github.com/boffti/statuswire-feeds/blob/main/TRUST.md). That host sees your IP address and browser details. |
| Add to Slack, Add to Discord, only when the feed service offers them | Your browser goes to `slack.com` or `discord.com` | The service's own consent page, asking only to post to one channel you pick: the `incoming-webhook` scope on Slack, `webhook.incoming` on Discord. The address carries the app's public client id, the way back (`<this site>/alerts`) and the random state. You pick the channel and approve there; the dashboard's code never sees your Slack or Discord account. Slack or Discord sends you back with a one-time code, which the page sends to the feed service, after checking the state matches and taking the code out of the address bar. Discord makes a new webhook in the channel each time; deleting the alert does not remove it, which you do in the channel's settings. |
| The accounts server, Owner and Accounts modes only | The host that serves the dashboard, `/api/*` | The sign-in, welcome, setup and account settings pages send what you type there and your session cookie. The invitation page sends the secret from the link in your email, to show what the invitation is for. It takes the secret out of the address bar at once and does not store it. The sidebar and the wall's header ask `/api/me` who is signed in, once per page load. With sign-up closed, as on the hosted wall, they ask only in a browser that has `statuswire:used-sign-in`, so a visitor's browser sends nothing here until they press "Sign in" or open an invitation link. What the server keeps is in [Accounts](#accounts-owner-and-accounts-modes). |
| Link previews, not made by the dashboard's code | The host that serves the dashboard | When a wall link is pasted into a chat app, that app may fetch the page and its preview picture, `/og.png`, from this host. Every link has the same preview. The wall in a view link sits after the `#`, which is not part of that request. |
| Vendor logos, only if this copy has a feed service | The feed service at that address, `/v1/logo/<id>` | One GET request per catalogue service on your wall, with its catalogue id in the address, so that host learns which catalogue services are on your wall. When a provider on your wall (Cloudflare, AWS, Azure, Google Cloud, Fastly, Akamai) has an open incident, its card also shows the logos of up to five other catalogue services whose open incidents name it, so their logos are asked for too, and the list in its hover card asks for the rest it shows. The same goes for the card a wall shows when several companies' open incidents name one of those providers. The Map page asks for the logos of the vendors its search and its side panel show, so that host can tell which vendor you looked up there, but not what you typed. It sees your IP address and browser details. A custom feed gets no logo request and shows letters instead, so its address is never sent. A build without a feed service asks for no logos and shows letters for every service. The lists of every vendor, on Catalog and Feed health, cut their logos from one picture served with the page; only a vendor missing from it is asked for by its id. No third-party icon service is contacted. |
| Cloudflare Web Analytics, only if `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` was set when it was built | The script from `static.cloudflareinsights.com`, the page view to `cloudflareinsights.com` | One page view with load timings. See [Page views on the hosted sites](#page-views-on-the-hosted-sites). |
| GoatCounter, only if `NEXT_PUBLIC_GOATCOUNTER_URL` was set when it was built | The script from `gc.zgo.at`, the page view to the address that was set | One page view. See [Page views on the hosted sites](#page-views-on-the-hosted-sites). |

### The feed service behind the wall

A copy has a feed service in one of two ways:

- **Behind the wall's own address.** The Compose install works this way ([self-host.md](docs/self-host.md)). Browsers ask the wall for `/feeds/...`, and the wall's server passes the request on to the feed service named by `FEEDS_URL`, which is read when the server starts. So for every row above, "its address" is the wall's own, and your browser contacts no other host for it.
- **At an address of its own**, fixed by `NEXT_PUBLIC_FEEDS_URL` when the dashboard was built. Browsers ask it directly. The hosted wall works this way.

With neither, no feed service is contacted.

What the wall's server does with a request for `/feeds` (`app/feeds`):

- It goes to `FEEDS_URL` only. The request chooses a path and a query, not a host. A redirect is handed back and not followed.
- Cookies are never passed on. Neither is any header but the few the feed service reads: the content type, caching and MCP headers, and `Origin`.
- An alert's manage key or stop key, in the `Authorization` header, is passed on to your own feed service. This happens only on that alert's own address (`/v1/alerts/<id>`, and `/test` under it), only for the actions that need it, and only when it has the shape of such a key. On every other path, and for any other kind of credential, the header is dropped.
- The visitor's IP address is passed on only when `CLIENT_IP_HEADER` names the header your own proxy sets (`RELAY_CLIENT_IP_HEADER` on the wall alone). The feed service uses it for its rate limits. An address the visitor writes in any other header is dropped.
- Request bodies over 64 KiB are refused, and a request ends after 30 seconds.
- It stores nothing and logs no request. If the feed service breaks off in the middle of an answer, the wall's log gets an error with its stack trace, which names no visitor, address or path.

Every outside address written in the source is listed in [`outbound.json`](outbound.json) with what it is for. `pnpm check` fails if the source names an address that is not on that list, so a new connection cannot be added without changing the list.

To see for yourself, open your browser's developer tools, go to the Network tab and reload. The table above should be everything you see.

## Accounts: Owner and Accounts modes

An install can turn on sign-in by setting `MODE=owner` or `MODE=accounts` ([how](docs/self-host-accounts.md)). Then it also runs the accounts server in `server/`, on Cloudflare with a D1 database or on Node with a SQLite file. Open mode, the default, has none of this: no database, no cookie, and none of the account code in the pages.

**The hosted wall**, app.statuswire.foo, runs Accounts mode with sign-up closed (`SIGNUP=closed`), from the root `wrangler.jsonc`. Its database is a Cloudflare D1 database in the project's Cloudflare account. Only people who already have an account get a sign-in code, and addresses someone with an account has invited, while the invitation works: signing in with an invited address makes an account. A visitor uses the wall as in Open mode, with a "Sign in" link added: no cookie is set, and until they press that link, or open an invitation link, their browser sends nothing to the accounts server (`statuswire:used-sign-in`, above). Everything below holds for it, with `MAIL=ses` through Amazon SES in `us-east-2` (`email.us-east-2.amazonaws.com`), sign-in emails from `sign-in@mail.statuswire.foo`, and Google and GitHub sign-in once their keys are set, for an account that has connected them. The attacks this design answers, and what it does not cover, are in [docs/accounts-threats.md](docs/accounts-threats.md).

**What the accounts server stores**, in its own database:

| Table | What it holds |
| --- | --- |
| `user` | Email address, which never changes (a new address is a new account), the name you give (empty for an email sign-in until you set one; Google or GitHub's name otherwise; control, direction and other invisible characters taken out, at most 100 code points), whether the email is verified, whether you are the instance admin, and, if the instance admin bans you, why and until when. No picture. |
| `session` | One row per signed-in browser: a random token, when it was made, last renewed (at most once a day) and when it ends (7 days), and your active organization. No IP address and no browser string. Settings lists your sign-ins by these dates; the token is never in an answer. |
| `account` | How you sign in: email, Google or GitHub, with that provider's id for you. No Google or GitHub tokens. A Google or GitHub sign-in is never joined to an existing account because the email address matches. It is added by signing in with it where sign-up is open, or with Connect in Settings, which needs a sign-in from the last 5 minutes and that provider's verified address to be the account's. |
| `verification` | Sign-in codes waiting to be used, for 5 minutes: your email address, and a hash of the code together with the random ticket in your browser's `__Host-sw_ask` cookie. The ticket is not stored but as a hash, so the code cannot be worked out from the row. Setup codes, as a hash, for 24 hours. A random state for each Google or GitHub sign-in that is started, for 10 minutes; for one started with Connect in Settings it also holds your user id and email address. |
| `organization`, `member` | Your personal organization and any others you make or join: the name, its members, their roles and when they joined, and whether its Owner has named it or skipped that on the welcome page (`"named": true` in its `metadata`). Everyone in an organization can see the names, email addresses and roles of the people in it. |
| `invitation` | Accounts mode only. The email address someone invited, which may be the address of a person with no account here; the role, who invited them, when, and a hash of the secret in the emailed link. It works for 7 days, or 7 more each time it is sent again. It is deleted when it is accepted, declined or cancelled, when its sender may no longer send it, is banned or deletes their account, and when its organization is deleted. One that runs out goes with the other rows that have run out (below). |
| `limit_counter` | Counts for the sign-in and invitation limits, keyed by an HMAC of an email address, an IP address, an organization's id, or the ticket a sign-in code goes with (tries at that code), made with the install's secret, never the address itself. |

On Cloudflare, each `/api` request is also counted per minute by IP address (IPv6 by /64), to refuse some floods. This is a weak first layer. Each running copy of the server keeps its own count, and Cloudflare brings the counts together in the background ([Accuracy](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#accuracy)), so a flood spread over several connections can pass it. The exact limits are the ones in `limit_counter`. Cloudflare holds the flood count; the code does not store or log the address.

Rows that have run out (sign-in codes, setup codes, sign-in states, sessions, invitations) and counts older than two days are deleted at most every 10 minutes, by the first request after that which counts toward a limit.

Walls stay in your browser in every mode.

**Cookies.** `__Host-sw_session`, set when you sign in: `HttpOnly`, `Secure`, `SameSite=Lax`, for this host only, for 7 days. `__Host-sw_ask`, set when you ask for a sign-in code, with the same protections, for 5 minutes: a random ticket and nothing else. The code works only together with it, so only in the browser that asked. It is removed when you sign in with the code. While you sign in with Google or GitHub there is also `sw.state`, for 5 minutes, which ties the provider's answer to your browser.

**Deleting.** "Delete my account" in Settings removes your user row, sessions, sign-in methods, memberships, every organization you were the only member of, invitations to your address and invitations you sent, any sign-in codes waiting for it (both matched in any letter case), a Connect you started and did not finish, and the counts of sign-in emails to your address, in one transaction. The counts of invitations you sent, or that were sent to you, stay until they are older than two days, so that deleting an account does not hand its daily allowance back; they are kept under an HMAC of the address, not the address. Organizations with other people in them stay. While you own one of those it is refused: hand it over or delete it first. When the instance admin removes someone, the same rows go, under the same rule. Deleting an organization removes its members' roles in it and its invitations, not the people. It needs a sign-in from the last 5 minutes. Copies outside the database are not reached: the install's backups, the operator's logs, and the mail provider's records of emails it sent.

**What the accounts server sends, and to where.** Only what the install has set up:

| Connection | Goes to | What it carries |
| --- | --- | --- |
| Sign-in email, `MAIL=ses` | Amazon SES, `email.<region>.amazonaws.com` | Your email address, the subject and the email with its code. The code is not in the subject. |
| Sign-in email, `MAIL=smtp` | The install's own mail server | The same. |
| Invitation email, Accounts mode only | The same mail service as sign-in emails | The invited address, and the email: the address of the person who invites, the role, and the link. Not the organization's name. |
| Sign-in email, `MAIL=console` | Nowhere: printed to the server log. Allowed only when the install runs on localhost. | |
| Google sign-in, if set up | Your browser to `accounts.google.com`; the server to `oauth2.googleapis.com` | The server swaps the one-time code for your name, email address and Google id. Sign-in with an ID token sent by the browser is off, so the server never fetches Google's signing keys. |
| GitHub sign-in, if set up | Your browser to `github.com`; the server to `github.com` and `api.github.com` | The server swaps the one-time code for a token, reads your profile and email addresses once, and keeps your name, email address and GitHub id. |
| Turnstile, if set up | Your browser loads Cloudflare's check from `challenges.cloudflare.com`; the server sends it the check's answer and the secret key | No IP address or email address from the server. Cloudflare's own script sees your browser, as any page it runs on does. |

**Logs.** The accounts server writes one JSON line per event to standard output (Workers Logs on Cloudflare, where `server/wrangler.jsonc` and the hosted wall's `wrangler.jsonc` keep them and turn off Cloudflare's per-request invocation logs). statuswire's own lines hold event names, roles, and the ids of requests, people, organizations, members and invitations, not names, email addresses, IP addresses or tokens; the exception is `MAIL=console`, which prints each email in full. A failure is logged with the error's name and code and the request id, never its message, since a failed database query's message holds the query's values and a mail provider's answer can name the address. Warnings from Better Auth are passed through as one line each, with its own message, cut before any query values and with anything shaped like an email address replaced by `[address]`; its unexpected errors are logged by statuswire as above. Workers Logs keeps lines for up to 7 days. ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)) No error-tracking service is used.

**The instance admin** runs the install. Through Better Auth's admin API they can list people, ban and unban them, end their sessions, and remove them. That is all: they cannot sign in as anyone else, change anyone's email address, name, role or password, make accounts, or see session tokens. Those routes answer 404. Someone with the server itself (its database, its secret or its mail) can still do anything, as on any install.

## Page views on the hosted sites

The hosted wall (app.statuswire.foo) and the landing page (statuswire.foo) count page views with [GoatCounter](https://www.goatcounter.com/). The project's own deploy, `.github/workflows/ci.yml`, sets `NEXT_PUBLIC_GOATCOUNTER_URL` for each, from variables in the repo's `production` environment. The code also supports [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/), which the hosted copies do not turn on. Each is switched on at build time by its own variable, and both pages use the same code for it, `components/analytics.ts`. A build without the variables has no analytics script in its pages and sends nothing to either service. A copy you build yourself counts nothing unless you set them. The embedded wall, `/embed`, loads neither script even when they are set: it sits on someone else's site, and their visitors are not counted. The sign-in, welcome, setup, invitation and account settings pages load neither script either, in any build: they are about one person, and the links in sign-in and invitation emails open two of them with a secret in the address. Links into them are full page loads, so a script loaded on another page is gone by then.

Neither one is told which services are on your wall. Both see your IP address and browser details, as any web request does.

**Cloudflare Web Analytics**, with `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`. The browser loads `beacon.min.js` from `static.cloudflareinsights.com` and posts to `cloudflareinsights.com/cdn-cgi/rum`. Per Cloudflare's docs, it sends the page address, the referring page, page-load and Core Web Vitals timings, and memory use, and Cloudflare reports page views and visits by country, browser, operating system and device type. It sets no cookies and uses no `localStorage` or `sessionStorage`. Cloudflare says it drops the IP address at the nearest data centre and does not store it. ([Data collected](https://developers.cloudflare.com/speed/observatory/rum-beacon/), [Dimensions](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/))

**GoatCounter**, with `NEXT_PUBLIC_GOATCOUNTER_URL`, the count address of a GoatCounter site. The browser loads `count.js` from `gc.zgo.at` and sends a page view to that address. Its script sends the page path and query string, the referring page, the screen width and whether the browser looks automated. The page title is sent empty, because the wall's tab title names any service with an open incident. Per GoatCounter's docs, it stores counts per hour or day rather than a row for each page view, keeps browser, system, country, language and screen width each in a separate count, holds IP address and browser details in memory for up to 8 hours to tell repeat visits apart, and never writes them to disk. It sets no cookies. ([Privacy policy](https://www.goatcounter.com/help/privacy), [Sessions and visitors](https://www.goatcounter.com/help/sessions))

GoatCounter's FAQ says it ignores Do Not Track. Cloudflare's docs do not say either way.

## When you build it yourself

These are done by tools, not by statuswire's code.

- `pnpm install` downloads packages from the npm registry.
- `next build` downloads the font files from Google Fonts once and bundles them. Your visitors' browsers do not contact Google. ([Next.js docs](https://nextjs.org/docs/app/api-reference/components/font))
- `next dev` and `next build` send anonymous usage data to the Next.js project unless you set `NEXT_TELEMETRY_DISABLED=1`. ([Next.js telemetry](https://nextjs.org/telemetry)) The Dockerfiles, the release workflow, `pnpm deploy:wall` and `pnpm deploy:site` set it. `pnpm dev`, `pnpm build`, `pnpm build:static` and `pnpm site:build` do not: set it yourself, or run `pnpm exec next telemetry disable` once.
- `docker compose up` with `compose.yaml` downloads the two images from GitHub's registry, `ghcr.io`, the first time, and `docker compose pull` asks it for newer ones. Nothing asks by itself. The images are built by `.github/workflows/release.yml` in each repo, which signs a build record for each one.
- `pnpm test:accounts` starts the accounts server on `localhost`, drives Chrome against it, and calls Cloudflare's Turnstile check with Cloudflare's published test keys. Google and GitHub are stood in for by a local stub; no email is sent. For the Docker image for accounts (`server/Dockerfile`), the SQLite driver's npm package holds a prebuilt binary for Linux on x64 and arm64, which is used; on other processors it is compiled from the source in the package. Either way pnpm runs node-gyp for it, which downloads Node's header files from `nodejs.org`, as it does for a `pnpm install` on your own machine.
- `pnpm deploy:wall` and `pnpm deploy:site` run Wrangler, which sends usage data about each command to Cloudflare unless told not to. Both scripts set `WRANGLER_SEND_METRICS=false`. If you run `wrangler` yourself, set it too. ([Wrangler telemetry](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/telemetry.md)) A deploy would also send Cloudflare the names and versions of this project's npm packages; both `wrangler.jsonc` files turn that off (`dependencies_instrumentation`). ([Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/))

## Logs

The landing page is served as Cloudflare Workers static assets, with no Worker script. So is the hosted wall, except `/api/*`, which runs the accounts Worker and writes the log lines in [Accounts](#accounts-owner-and-accounts-modes); an install of your own in Owner or Accounts mode on Cloudflare works the same way. Cloudflare's docs say requests served by static assets do not run a Worker and do not write Workers Logs. ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)) Cloudflare still handles each request as the host, as any host does.

## Reporting a problem

See [SECURITY.md](SECURITY.md).
