# statuswire: proposed architecture {#statuswire-architecture}

Split statuswire into two public repos: a **dashboard** people look at, and a **feeds service** that reads every vendor once and publishes the result as plain files. Nothing on this page is built yet except the dashboard and the vendor list.

- The dashboard never talks to a database. It downloads small files that Cloudflare caches for 60 seconds.
- A worker reads each vendor every 1 to 5 minutes and saves only what changed.
- Git holds code and the vendor list. Live status data never goes through git.
- Every part has a self-hosted equivalent. A firm can run the whole system on its own machines, with its own mail server and chat.

@answer scope="Proposal, 15 Dec 2026 · hosted version on Cloudflare Workers Paid"
@meta locale=en
@source cf-limits title="Cloudflare Workers limits" url=https://developers.cloudflare.com/workers/platform/limits/
@source cf-pricing title="Cloudflare Workers, D1 and R2 pricing" url=https://developers.cloudflare.com/workers/platform/pricing/
@source cf-ratelimit title="Workers Rate Limiting binding" url=https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

## How do the pieces connect? {#pieces}

@architecture id=system-map title="statuswire system map"
| vendors | Vendor status pages | external |
| reader | Reader worker | backend |
| history | History database | database |
| files | Published files | database |
| cache | File cache | cloud |
| wall | Hosted dashboard | frontend |
| selfhost | Self-hosted app | frontend |
| alerts | Alerts worker | backend |
| email | Email sender | external |
| chat | Chat webhooks | external |
| check | Nightly adapter check | backend |
| vendors > reader | every 1 to 5 min | emphasis |
| reader > history | changes only | |
| reader > files | snapshot and feeds | emphasis |
| files > cache | 60 s | |
| cache > wall | | emphasis |
| cache > selfhost | | |
| history > alerts | new updates | |
| alerts > email | | |
| alerts > chat | | |
| vendors > check | once a night | dashed |

@steps id=system-steps
| s-vendors | Vendor status pages | About 350 have a working feed today. Others publish JSON and need a small adapter. | system-map | vendors |
| s-reader | Reader worker | Runs on a timer. Fetches each vendor, turns the answer into one common shape, and compares it with the last result. | system-map | reader |
| s-history | History database | Keeps every incident and update, so reports and alerts have a record to read. | system-map | history |
| s-files | Published files | One `current.json` for the whole wall, plus one feed per vendor. | system-map | files |
| s-cache | File cache | Serves the files to everyone. The worker is not involved in reads. | system-map | cache |
| s-email | Email sender | Any mail service. The hosted version uses Amazon SES. A firm points it at its own mail server. | system-map | email |
| s-chat | Chat webhooks | Slack, Teams, Discord or any address that accepts a web request. Each firm supplies its own. | system-map | chat |
| s-alerts | Alerts worker | Sends each new update once to the people subscribed to that vendor. | system-map | alerts |
| s-check | Nightly adapter check | Runs every adapter against the live page and opens an issue when one stops making sense. | system-map | check |

The map names roles, not products. The next panel says what fills each role in the hosted version and in a firm's own install.

## What fills each role, hosted and self-hosted? {#roles}

| Role | Hosted version | Self-hosted |
| --- | --- | --- |
| Reader and alerts workers | Cloudflare Workers | The same code in a container |
| Timer | Cloudflare cron trigger | Built-in scheduler |
| History database | Cloudflare D1 | SQLite file, or Postgres |
| Published files | Cloudflare R2 | Local folder, or any S3-style store |
| File cache | Cloudflare cache | Optional; any reverse proxy |
| Email sender | Amazon SES | The firm's own SMTP server |
| Chat webhooks | Addresses users paste in | The firm's own Slack, Teams or Discord |
| Sign-in | None; no accounts | The firm's identity provider |
| Nightly adapter check | GitHub Actions | Not needed; fixes arrive as updates |

@callout level=warning title="This shapes how the workers are written"
Write the reader and alerts logic as plain TypeScript with no Cloudflare calls inside it. Give it four small interfaces: database, file store, mail and timer. Cloudflare and the container each supply their own versions. Bolting this on later means a rewrite.

## What lives in each repo? {#repos}

| Repo | Holds | Deploys to |
| --- | --- | --- |
| `statuswire` | Dashboard, self-hosted server, Docker files | Hosted site, or the user's own machine |
| `statuswire-feeds` | Vendor list, adapters, reader and alerts workers, nightly check | Cloudflare |

Both repos are public. Contributors can only fix a broken adapter if they can see it. The private parts are operational: the history database, the secrets and the email setup.

The two repos share one contract: the shape of `current.json` and the feed addresses. Put a version in the path from day one, for example `/v1/current.json`. A careless change there breaks every self-hosted install.

@callout level=note title="When to split"
Do not split today. The feeds side is one script and one JSON file. Create the second repo when the reader worker is built.

## What happens in one read cycle? {#cycle}

@sequence id=read-cycle title="One read cycle"
| actor timer | Timer | cloud |
| actor reader | Reader worker | backend |
| actor vendor | Vendor status page | external |
| actor history | History database | database |
| actor files | Published files | database |
| timer | reader | Run, every minute |
| reader | history | Which vendors are due? |
| history | reader | Due list | return |
| reader | vendor | Fetch, only if changed |
| vendor | reader | New data, or "not modified" | return |
| reader | history | Save new updates | emphasis |
| reader | files | Rewrite snapshot and that vendor's feed | emphasis |

@steps id=cycle-steps
| c-due | Which vendors are due? | Vendors with an open incident are due every minute. Quiet vendors are due every 3 to 5 minutes. | read-cycle | reader |
| c-fetch | Fetch, only if changed | The request carries the last version seen. Most vendors answer "not modified", which costs them almost nothing. | read-cycle | vendor |
| c-save | Save new updates | A quiet cycle writes nothing. If an adapter fails, the vendor is marked "could not read" in the same cycle. | read-cycle | history |
| c-publish | Rewrite snapshot | Only when something changed. Readers pick it up within 60 seconds. | read-cycle | files |

@callout level=warning title="Never show green when blind"
A vendor that could not be read must say so on the wall. One false all-clear costs more trust than a missing vendor.

## Where is data stored? {#storage}

| Store | Holds | Who reads it |
| --- | --- | --- |
| Git (`statuswire-feeds`) | Vendor list and adapter code | Contributors, the workers |
| History database | Incidents, updates, read health, alert subscriptions | Workers only |
| Published files | `current.json`, per-vendor feeds, the published vendor list | Everyone, through the cache |
| Browser storage | Each visitor's chosen vendors | That visitor only |

@erd id=history-model title="History database"
| entity vendor | vendor |
| entity incident | incident |
| entity upd | incident_update |
| entity sub | subscription |
| vendor.id | text | pk |
| vendor.read_state | text | |
| vendor.last_ok_at | datetime | |
| incident.id | text | pk |
| incident.vendor_id | text | fk | vendor.id |
| incident.state | text | |
| incident.started_at | datetime | |
| upd.id | text | pk |
| upd.incident_id | text | fk | incident.id |
| upd.stage | text | |
| upd.posted_at | datetime | |
| sub.id | text | pk |
| sub.vendor_id | text | fk | vendor.id |
| sub.destination | text | |
| sub.verified_at | datetime | |
| incident > vendor | many:one | reported by |
| upd > incident | many:one | part of |
| sub > vendor | many:one | watches |

The diagram shows the main tables and key columns only. Two more tables sit behind alerts: `destination` holds each verified email address or webhook, encrypted, and `delivery` records every alert sent.

The `delivery` table is the alert outbox. An update is sent to a destination only if no `delivery` row exists for that pair. That rule prevents duplicate alerts without a queue.

## How do readers get data without overloading it? {#reads}

@list
In the hosted version, serve the files from R2 on a custom domain with caching on, not through a worker. Cloudflare bills every request that reaches a worker, cached or not.[](source:cf-pricing)
Mark each file "good for 60 seconds". Any number of dashboards then cost about one file read per region per minute.
Load `current.json` for the wall. Fetch one vendor's feed only when someone opens its detail view.
Keep reads open: no sign-up and no key.
Put the Workers rate limiter on the few routes that do reach a worker, such as history queries and alert sign-up.[](source:cf-ratelimit)

@callout level=note title="Rate limits are approximate"
Cloudflare counts them separately in each location, so a burst can pass the limit briefly. Treat them as a backstop behind the cache.

## Does the hosted version fit the 5 dollar plan? {#cost}

Estimate for 500 vendors read every 2 minutes on average. These are calculations from Cloudflare's published limits, not measurements.

| Item | Estimated use | Included in the plan |
| --- | --- | --- |
| Timer runs | 43,200 a month | 10 million requests a month |
| Vendor fetches per run | About 250 | 10,000 per run |
| Database rows written | Under 1 million a month | 50 million a month |
| File writes | At most 43,200 snapshot writes a month | 1 million a month |
| Stored files and history | Well under 1 GB in year one | 10 GB files, 5 GB database |

Arithmetic: 1 run a minute × 60 × 24 × 30 = 43,200 runs. 500 vendors ÷ 2 minutes = 250 fetches per run, or 360,000 a day.[](source:cf-limits)

@callout level=warning title="One limit shapes the reader"
A worker can hold only 6 outgoing connections at once.[](source:cf-limits) 250 fetches at 6 at a time need short timeouts, or the run overlaps the next one. Give each fetch about 8 seconds, and split vendors across several timers if runs get long.

## What does a self-hoster run? {#selfhost}

| Mode | They run | Depends on the hosted feeds |
| --- | --- | --- |
| Wall only | The dashboard as static files | Yes {caution:Default} |
| Team server | One container: dashboard, alerts, SQLite, their own mail and chat | Yes, for vendor data only |
| Fully independent | Team server plus their own reader | No {good:Nothing leaves the firm} |

The team server adds what an IT team needs. That means sign-in through the company identity provider, teams with their own walls, and alert routing. It also means a vendor inventory and an audit log. 
In the team server, alerts already go out through the firm's own mail server and chat. Subscriber addresses never reach the hosted service.

A compose file with Postgres is optional for larger installs. No queue until load proves one is needed.

## What gets built, in what order? {#order}

- [ ] Add the roughly 30 missed feeds and the shared JSON adapter for 19 more vendors
- [ ] Reader core in plain TypeScript behind the four interfaces, with Cloudflare versions first
- [ ] Publish `/v1/current.json` from the hosted reader
- [ ] Point the dashboard at the snapshot, keeping direct feed reads as the fallback
- [ ] Nightly adapter check in GitHub Actions
- [ ] Split out `statuswire-feeds`
- [ ] Alerts worker: email with double opt-in, then chat webhooks
- [ ] Container versions of the four interfaces: SQLite, local files, SMTP, built-in scheduler
- [ ] Team server: sign-in, teams, inventory, audit log

## What is decided, and what is still open? {#decisions}

| Question | Answer |
| --- | --- |
| Name and repos | `statuswire` and `statuswire-feeds` {good:Decided} |
| Domain | `statuswire.foo`, once registered {good:Decided} |
| Licence | MIT for both repos {good:Decided} |
| Alert email domain | `statuswire.foo`, sending from a subdomain such as `alerts.statuswire.foo` {good:Decided} |
| How long to keep history | Open; decide when the reader is running {caution:Later} |
| Bulk history download | Open; decide with the question above {caution:Later} |

Sending alerts from a subdomain keeps a spam complaint about alerts from hurting mail sent from the main domain.
