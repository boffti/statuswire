# Modes: Open, Owner and Accounts

statuswire runs in one of three modes, set with `MODE` when the wall is built and when the server starts.

| Mode | Who signs in | What runs |
| --- | --- | --- |
| `open` (the default) | Nobody. Walls live in the browser. | Only the static wall. No database, no account code, no `/api` routes but `/api/health`. |
| `owner` | You, and nobody new: sign-up is always closed. | The static wall plus the accounts server. |
| `accounts` | Anyone who signs up, if `SIGNUP=open`. Closed by default. | The static wall plus the accounts server, which also keeps each organization's walls. |

In Owner and Accounts modes people sign in with a six-digit code sent by email, and with Google or GitHub if you set them up. There are no passwords. The code is typed into the page that asked for it and works only in that browser. Each person gets a personal organization and is its Owner. Organization roles are Owner, Admin, Member and Viewer; each organization has exactly one Owner.

In Accounts mode people can make more organizations and invite others:

| Who | What they can do in an organization |
| --- | --- |
| Owner | Everything: rename it, hand it over to another member, delete it, and invite, change and remove Admins, Members and Viewers. Add, change and delete its walls. The Owner cannot leave without handing over first. |
| Admin | Invite, change and remove Members and Viewers. Not other Admins, and not the Owner. Add, change and delete its walls. |
| Member | Add, change and delete its walls, see who is in it, and leave. |
| Viewer | Look at its walls, see who is in it, and leave. |

Nobody can change their own role. An organization cannot be left or deleted by someone who has no other. Handing over makes the old Owner an Admin.

An invitation goes to an email address, with a role. The person signs in with that address (by a code, Google or GitHub) and accepts. **With `SIGNUP=closed`, an invitation lets that one address make an account while it is waiting**, so in Accounts mode everyone with an account can bring people onto the install, whatever their role elsewhere: everyone is the Owner of their personal organization. Owner mode has no invitations and no further organizations.

After signing in, a person lands on the wall. The first time, the Owner of the personal organization sees a welcome page first: one field to name the organization (it starts as the person's name, or the part of their email address before the @), Continue, or Skip for now. Either choice is kept with the organization, so the page does not show again; someone who is not the Owner of their active organization never sees it. Someone sent to sign in from another page goes back to that page, after the welcome page the first time. Only a path on the same site is followed; anything else goes to the wall. This is the same for a code by email, Google and GitHub, and for the first admin after `/setup`.

The first person is the **instance admin**. That role is for running the install and is separate from any organization role. The instance admin cannot sign in as anyone else.

## Open mode

Nothing changes from a plain wall. Build with `pnpm build:static` and serve `out/`, or use the Docker image. See [self-host.md](self-host.md).

## Owner and Accounts modes with Docker (a SQLite file)

This is a setup of its own, built from a checkout of this repo. Its server has no relay, so services whose status pages refuse browsers can be read only through a feed service. Without one they show "Couldn't read this feed". Give the build the address of yours as `NEXT_PUBLIC_FEEDS_URL`: an install from [self-host.md](self-host.md) has it at `/feeds` under its own address, such as `https://wall.example.com/feeds`, and [the feed service alone](https://github.com/boffti/statuswire-feeds/blob/main/docs/run-your-own.md#in-docker) is at the address you give it. Browsers read it directly, so it must be an address they can reach.

To try it on your own machine first, with no email and no web address:

```sh
docker build -f server/Dockerfile --build-arg MODE=accounts \
  --build-arg NEXT_PUBLIC_FEEDS_URL=http://localhost:3080/feeds -t statuswire-accounts .
docker run -d --name statuswire-accounts --restart unless-stopped -p 127.0.0.1:3000:3000 -v statuswire-data:/data \
  -e BASE_URL=http://localhost:3000 -e BETTER_AUTH_SECRET="$(openssl rand -base64 32)" -e MAIL=console \
  statuswire-accounts
```

The log shows the setup code, then each email with its sign-in code:

```sh
docker logs -f statuswire-accounts
```

`MAIL=console` works only while `BASE_URL` is a localhost address.

For an address of your own, `WALL_URL` and `BASE_URL` are both that address. `WALL_URL` is fixed in the pages by the build, for the preview chat apps show for a shared link; `BASE_URL` is read when the server starts.

Make a secret once, and keep it:

```sh
SECRET="$(openssl rand -base64 32)"
```

```sh
docker build -f server/Dockerfile --build-arg MODE=accounts --build-arg WALL_URL=https://status.example.com \
  --build-arg NEXT_PUBLIC_FEEDS_URL=https://wall.example.com/feeds -t statuswire-accounts .
docker run -d --name statuswire-accounts --restart unless-stopped -p 127.0.0.1:3000:3000 -v statuswire-data:/data \
  -e BASE_URL=https://status.example.com \
  -e BETTER_AUTH_SECRET="$SECRET" \
  -e MAIL=smtp -e MAIL_FROM="statuswire <status@example.com>" -e SMTP_URL="smtps://user:pass@mail.example.com:465" \
  statuswire-accounts
```

Put a reverse proxy with TLS in front (Caddy, nginx), pointing at `127.0.0.1:3000`. If no sign-in code arrives, look in the log for a line that says `mail_failed`: `docker logs statuswire-accounts`. The port is bound to 127.0.0.1 so the server can be reached only through the proxy; set `CLIENT_IP_HEADER` to the header the proxy fills in (below). Use `--build-arg MODE=owner` and leave out `SIGNUP` for Owner mode. To let anyone sign up in Accounts mode, build with `--build-arg SIGNUP=open`: it sets sign-up for both the pages and the server, so leave `SIGNUP` out of `docker run`. Keep the same `BETTER_AUTH_SECRET` across restarts: changing it signs everyone out. On `docker stop` (SIGTERM) the server stops taking requests and waits up to 10 seconds for sign-in emails it has started to go out.

The server keeps its database in `/data/statuswire.db` and sets up its tables when it starts. It serves the wall from `out/` and the API at `/api`.

Without Docker: `MODE=accounts pnpm build:static`, then `node server/node.ts` with `MODE=accounts` and the settings below (`DB_FILE` defaults to `data/statuswire.db`).

## The first admin

A new install has no admin, so the server prints a one-time setup code to its log when it starts:

```
{"level":"warn","event":"setup_code","message":"setup_code","code":"ABCD-EFGH-JKLM","open":"https://status.example.com/setup",...}
```

Open `/setup`, enter the code and your email address, and type in the six-digit code that arrives. That makes you the instance admin. Use an address that has no account here yet: one that has is refused, since the admin role is given only when an account is made. Each code works for 24 hours, and every code stops working once an admin exists. On Cloudflare there is no start-up: each Worker instance prints a code on the first request it handles. A deploy prints one, and Cloudflare prints more whenever it starts another instance (after a quiet spell, or in another location). Any of them works. To find one, open your Worker in the Cloudflare dashboard, go to its Observability tab, open a row that says `setup_code`, and copy `code`.

## On Cloudflare (D1)

Wrangler comes with `pnpm install`: run each `wrangler` command below as `pnpm exec wrangler`.

`server/wrangler.jsonc` serves the same files from `out/` and runs a Worker for `/api/*` only, with a D1 database. Its name, `BASE_URL`, `MAIL_FROM` and route use the placeholder `statuswire.example`: put in your own before you deploy. It ships with `SIGNUP` set to `closed`.

1. `wrangler d1 create statuswire`, and put the id it prints in `server/wrangler.jsonc`.
2. `wrangler d1 migrations apply DB --remote -c server/wrangler.jsonc`
3. Set the secrets with `wrangler secret put <NAME> -c server/wrangler.jsonc`: `BETTER_AUTH_SECRET`, and the mail, Google, GitHub and Turnstile secrets you use.
4. `MODE=accounts pnpm build:static`, then `wrangler deploy -c server/wrangler.jsonc`.

Set `WRANGLER_SEND_METRICS=false` for every `wrangler` command (see [TRUST.md](../TRUST.md)). A Worker cannot open SMTP connections, so use `MAIL=ses` there.

To try it locally: put `BETTER_AUTH_SECRET`, `MAIL=console` and `BASE_URL=http://localhost:8787` in `server/.dev.vars` (they replace the `vars` in the config), run `wrangler d1 migrations apply DB --local -c server/wrangler.jsonc`, then `pnpm accounts:worker`. It passes `--local-upstream localhost:8787` so that Wrangler does not present requests as coming from the configured domain.

## Upgrading an install that already has accounts

Migration `0002_one_owner` makes the database refuse a second Owner in an organization and a second membership of one person in it. It fails if there is one already: on Node the server then does not start, and on Cloudflare `wrangler d1 migrations apply` stops. Look for them first. This should list nothing:

```sql
SELECT 'two Owners' AS problem, organization_id, NULL AS user_id FROM member WHERE role = 'owner' GROUP BY organization_id HAVING count(*) > 1
UNION ALL
SELECT 'member twice', organization_id, user_id FROM member GROUP BY organization_id, user_id HAVING count(*) > 1;
```

Run it with `sqlite3 data/statuswire.db` (your `DB_FILE`), or with `wrangler d1 execute DB --remote -c server/wrangler.jsonc --command "..."`. For anything it lists, set all but one Owner's `role` to `admin`, or delete the extra `member` row, then upgrade.

## Settings

| Setting | Needed | What it does |
| --- | --- | --- |
| `MODE` | at build and start | `open`, `owner` or `accounts`. |
| `BASE_URL` | yes | The address people use, origin only, `https://` (`http://` only for localhost). Invitation links, the site named in sign-in emails and cross-site checks use it. |
| `BETTER_AUTH_SECRET` | yes | At least 32 characters; `openssl rand -base64 32` makes one. The server refuses to run with a missing, short or published example secret, or one that is not random (fewer than 8 different characters, or one part repeated). Spaces around it are ignored. |
| `SIGNUP` | at build and start | `closed` (default) or `open`. Closed: only people with an account, the first admin and, in Accounts mode, an invited address while its invitation works can sign in. The wall shows "Sign in" either way; closed, the sign-in page says new accounts are not open, and a visitor's browser asks the accounts server nothing until they press it or open an invitation link. Give the build the same value as the server (`MODE=accounts SIGNUP=open pnpm build:static`). Not allowed in Owner mode. |
| `MAIL` | no | `console` (default, localhost only: prints each email, code included, to the log), `smtp` (Node only) or `ses`. |
| `MAIL_FROM` | with smtp or ses | The sender, for example `statuswire <status@example.com>`. |
| `SMTP_URL` | with smtp | For example `smtps://user:pass@mail.example.com:465`. |
| `SES_REGION`, `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` | with ses | An IAM key that can only send email from a verified domain. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Adds "Continue with Google". Redirect address: `<BASE_URL>/api/auth/callback/google`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | no | Adds "Continue with GitHub". Callback address: `<BASE_URL>/api/auth/callback/github`. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | no | Adds a Cloudflare Turnstile check before a sign-in email is sent. Off without both. |
| `EMAIL_DAILY_BUDGET` | no | Emails the install sends per day, all addresses together: sign-in emails, and invitations up to a quarter of it, rounded down (none with a budget under 4). Default 200. Only emails the install tries to send count: not a malformed address, and not one it skips (an email your mail server then refuses still counts). Once it is spent, addresses with an account still get codes, up to `EMAIL_DAILY_CEILING`, and new addresses do not (they get the same answer, and no email). |
| `EMAIL_DAILY_CEILING` | no | The most emails the install sends in a day, to anyone, counted the same way. Default three times `EMAIL_DAILY_BUDGET`; it cannot be lower than the budget. Past it nobody gets a sign-in code until the next day, and the log has an `email_ceiling_reached` line. |
| `DB_FILE` | Node only | The SQLite file. Default `data/statuswire.db`; `/data/statuswire.db` in the Docker image. |
| `PORT` | Node only | Default 3000. |
| `CLIENT_IP_HEADER` | Node only | Behind a reverse proxy, the header it puts the visitor's address in, for example `x-real-ip`. It must be a header the proxy always sets itself, replacing any the visitor sent; otherwise a visitor can write their own address and dodge the limits. For a list header such as `x-forwarded-for`, the right-most entry is used, the one the nearest proxy added. With more than one proxy in a row (a CDN, then your own), the right-most entry is the CDN's address, not the visitor's: have the last proxy work out the visitor's address itself, trusting only the proxies before it, and put that in a header it overwrites. For example nginx's realip module (`set_real_ip_from` with the CDN's ranges, `real_ip_header X-Forwarded-For`, `real_ip_recursive on`), then `proxy_set_header X-Real-IP $remote_addr`; or Caddy's `trusted_proxies` (with `trusted_proxies_strict`, which reads the list from the right), then `header_up X-Real-IP {client_ip}`; and `CLIENT_IP_HEADER=x-real-ip`. Only set it when the server cannot be reached except through the proxy (bind the port to 127.0.0.1, as above). Without it the connection's address is used, so every visitor behind the proxy shares one set of limits. |

Google and GitHub never sign in to an account made another way just because the email address matches. Someone who signed up with a code by email connects them in Settings first (Sign-in and devices), within 5 minutes of signing in.

Settings that come in pairs must be set together. The server lists every problem it finds and stops.

## Limits

Set in `server/limits.ts`: 5 sign-in emails per address per 15 minutes and 20 per day, 20 per IP address per hour (an IPv6 address counts with the rest of its /64), the daily budget and ceiling above, 3 tries at each sign-in code, 30 codes typed in per IP address per hour (setup-code tries count with them), 100 requests per IP address per 10 seconds on each `/api/auth` path, and a request body of at most 64 KiB on every `/api` route. Better Auth adds its own stricter rule for starting a Google or GitHub sign-in: 3 per IP address per 10 seconds. The counts are kept in the database, so these limits are exact. On Cloudflare there is also a flood limit, set in `server/wrangler.jsonc` (`ratelimits`) to 300 requests per IP address per minute to `/api`, which refuses requests before the database is touched. It is a weak first layer: each running copy of the Worker keeps its own count and the counts meet in the background ([Accuracy](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/#accuracy)), so a flood spread over several connections can pass it. Add a [rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) for `/api/` at Cloudflare's edge as well. In Docker there is no flood limit; set one in your reverse proxy. Sign-in codes last 5 minutes, work once, and work only in the browser that asked. Deleting your data, handing over or deleting an organization, and connecting or disconnecting Google or GitHub need a sign-in from the last 5 minutes.

Organizations and invitations, also in `server/limits.ts`: a person can be the Owner of 5 organizations, the personal one included. An invitation works once, for 7 days, and an organization can have 50 waiting. Invitation emails, sending again included: 20 a day per person, 20 a day per organization, and 3 a day to one address. All of them together can use a quarter of `EMAIL_DAILY_BUDGET`, rounded down, and none go out once the budget is spent. The count per person goes by email address and is kept, as an HMAC, until it is older than two days, also if the account is deleted. Looking up an invitation by its link: 30 per IP address per hour.

## Logs

Errors, sign-in events and changes to organizations are written as one JSON line each to standard output, or to Workers Logs on Cloudflare. They hold event names and ids, not email addresses or tokens; the one exception is `MAIL=console`, which prints each email in full. A failure is logged with the error's name, code and request id, not its message. Nothing is sent to an error-tracking service.

## The API

`/api/openapi.json` describes every route: statuswire's own and Better Auth's under `/api/auth`. The organization and invitation routes are there in Accounts mode only. Requests that change something must come from a page at `BASE_URL` and carry JSON (`Content-Type: application/json`), at most 64 KiB of it. A body that is not valid JSON gets 400.
