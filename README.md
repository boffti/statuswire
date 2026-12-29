<p align="center">
  <a href="https://statuswire.foo"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/statuswire-stacked-dark.svg"><img src="docs/statuswire-stacked-light.svg" height="112" alt="statuswire"></picture></a>
</p>

<h3 align="center">Is it us, or them?</h3>

<p align="center">Every vendor's status page on one wall. Free, open source, and yours to host.</p>

<p align="center">
  <a href="https://statuswire.foo">Website</a> ·
  <a href="https://app.statuswire.foo"><b>Open the wall</b></a> ·
  <a href="#use-it-where-you-work">Terminal, CI, Claude</a> ·
  <a href="docs/self-host.md">Self-host</a> ·
  <a href="#docs">Docs</a> ·
  <a href="TRUST.md">Trust</a>
</p>

<p align="center">
  <a href="https://app.statuswire.foo/catalog"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffeeds.statuswire.foo%2Fv1%2Fvendors.json&query=%24.vendors.length&label=status%20pages&style=flat-square&labelColor=171717&color=52525b" alt="Number of status pages in the catalogue"></a>
  <a href="https://app.statuswire.foo/health"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ffeeds.statuswire.foo%2Fv1%2Fhealth.json&query=%24.totals.working&label=read%20right%20now&style=flat-square&labelColor=171717&color=16a34a" alt="Number of status pages being read right now"></a>
  <a href="https://github.com/boffti/statuswire/actions/workflows/ci.yml"><img src="https://github.com/boffti/statuswire/actions/workflows/ci.yml/badge.svg" alt="Checks on the main branch"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-52525b?style=flat-square&labelColor=171717" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/statuswire"><img src="https://img.shields.io/npm/v/statuswire?label=npm&logo=npm&logoColor=white&style=flat-square&labelColor=171717&color=cb3837" alt="The statuswire command on npm"></a>
  <a href="https://github.com/boffti/statuswire-action"><img src="https://img.shields.io/github/v/release/boffti/statuswire-action?label=GitHub%20Action&logo=githubactions&logoColor=white&style=flat-square&labelColor=171717&color=2088ff" alt="Latest release of the GitHub Action"></a>
  <a href="https://claude.ai/plugins/id/7eea8ed1-8491-4851-bdeb-684f65c70388%40anthropic-plugin-directory?via=directory"><img src="https://img.shields.io/badge/Claude-plugin-ae5630?logo=claude&logoColor=white&style=flat-square&labelColor=171717" alt="The statuswire plugin in Claude&#39;s directory"></a>
  <a href="https://github.com/boffti/statuswire-feeds/blob/main/docs/mcp.md"><img src="https://img.shields.io/badge/MCP-server-52525b?logo=modelcontextprotocol&logoColor=white&style=flat-square&labelColor=171717" alt="A remote MCP server for AI assistants"></a>
  <a href="docs/self-host.md"><img src="https://img.shields.io/badge/Docker-ghcr.io-2496ed?logo=docker&logoColor=white&style=flat-square&labelColor=171717" alt="Docker images on ghcr.io"></a>
</p>

<p align="center">
  <a href="https://app.statuswire.foo"><picture><source media="(max-width: 640px)" srcset="docs/images/wall-phone.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/images/wall.webp"><img src="docs/images/demo.gif" width="100%" alt="The wall during an OpenAI incident: its card is at the top, above quiet services. The animated version starts with the wall quiet, adds Notion from the catalogue, narrows its card to three of its 19 parts and sets up a Slack alert, then shows the incident, the alert arriving in a vendors channel, and wall mode."></picture></a>
</p>

Your team depends on services other people run. When something breaks, the first question is whether it is you or one of them, and answering it means opening their status pages one by one.

<p align="center">
  <a href="https://app.statuswire.foo"><picture><source media="(min-width: 1100px) and (prefers-color-scheme: dark)" srcset="https://feeds.statuswire.foo/v1/your-app-dark.svg"><source media="(max-width: 1099px) and (prefers-color-scheme: dark)" srcset="https://feeds.statuswire.foo/v1/your-app-phone-dark.svg"><source media="(max-width: 1099px)" srcset="https://feeds.statuswire.foo/v1/your-app-phone.svg"><img src="https://feeds.statuswire.foo/v1/your-app.svg" alt="An app and the services it uses. A service with an incident open now is red, and so is the app."></picture></a>
</p>

## What it does

<p align="center">
<a href="docs/wall-on-a-tv.md"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/tv-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/tv-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/tv-light.webp" width="100%"><img src="docs/images/tv-light.webp" width="49%" alt="A wall for the TV: a television showing an open OpenAI incident as a large card above tiles for Claude, GitHub and Slack"></picture></a>
<a href="docs/alerts.md"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/alerts-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/alerts-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/alerts-light.webp" width="100%"><img src="docs/images/alerts-light.webp" width="49%" alt="Alerts where you chat: a statuswire message in a vendors channel, saying OpenAI is reporting an incident, with its stage, title, text and start time"></picture></a>
<a href="https://app.statuswire.foo/map"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/map-light.webp" width="100%"><img src="docs/images/map-light.webp" width="49%" alt="Who depends on whom: a map of vendors grouped by sector, with lines from Cloudflare to the vendors that list it as a provider"></picture></a>
<a href="https://app.statuswire.foo/catalog"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/catalog-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/catalog-light.webp" width="100%"><img src="docs/images/catalog-light.webp" width="49%" alt="1,062 status pages, or paste your own: catalogue cards with a logo, a state and an Add to wall button; Claude is on the wall"></picture></a>
<a href="docs/embed-anywhere.md"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/embed-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/embed-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/embed-light.webp" width="100%"><img src="docs/images/embed-light.webp" width="49%" alt="Badges and embeds: a project README with live status badges for GitHub, Stripe, OpenAI and Supabase; OpenAI shows an incident"></picture></a>
<a href="#from-claude-or-another-ai-assistant"><picture><source media="(min-width: 1012px) and (prefers-color-scheme: dark)" srcset="docs/images/assistant-dark.webp"><source media="(max-width: 1011px) and (prefers-color-scheme: dark)" srcset="docs/images/assistant-dark.webp" width="100%"><source media="(max-width: 1011px)" srcset="docs/images/assistant-light.webp" width="100%"><img src="docs/images/assistant-light.webp" width="49%" alt="Ask an AI assistant: the question Is it us, or is OpenAI down, and the answer the statuswire tool gave: state, incident"></picture></a>
</p>

- **Only the parts you use.** Tick the parts of a service you depend on, and the wall ignores the rest.
- **One cause, one card.** When several of your services name the same provider in their incidents, [the wall groups them under it](docs/wall.md#when-several-services-name-the-same-provider).
- **How long it usually takes.** Each service shows its record: the last incident, how often they happen and how long they usually last.
- **Planned maintenance.** It is on the same timeline as incidents, before it starts.
- **A wall for each team.** Keep several, and share one read-only with a link. The list is in the link itself, so there is nothing to sign up for.
- **One log.** [Activity](https://app.statuswire.foo/activity) lists the incidents and maintenance of every service on your wall, for the past 24 hours, 7 days or 30 days.
- **Any other status page.** Paste its RSS or Atom address and it joins the wall.

## Use it where you work

The wall is one way to ask. These give the same answers, with no account and no key.

| Where | What you get |
| --- | --- |
| **Slack, Discord or a webhook** | [A message](docs/alerts.md) when a vendor you pick opens, updates or resolves an incident |
| **A terminal** | [`npx statuswire`](#from-a-terminal), one command from [npm](https://www.npmjs.com/package/statuswire) |
| **GitHub Actions** | [One step](#in-github-actions) that warns about incidents, and checks again if the job fails |
| **Claude** | [A plugin](#from-claude-or-another-ai-assistant) that answers "is it us, or them?" |
| **Any app that takes an MCP server** | [Four read-only tools](#from-claude-or-another-ai-assistant) at one address |
| **A README, a wiki or a dashboard** | [A live badge, or the whole wall](docs/embed-anywhere.md) |
| **Your own code** | [Open data](https://github.com/boffti/statuswire-feeds/blob/main/docs/api.md) as plain JSON files |

### From a terminal

It needs Node.js 22 or newer.

```bash
npx statuswire check stripe github npm   # what they report right now
npx statuswire why stripe github npm     # after a failed build: which had an incident since it started
```

```text
Open incidents: none reported.

Nothing reported: Stripe, GitHub, npm
```

It only warns. Add `--stop` to `check` to exit 1 when a listed service has an open incident. [The command](https://github.com/boffti/statuswire-feeds/blob/main/cli/README.md) has every option, and an example for CI.

### In GitHub Actions

```yaml
steps:
  - uses: boffti/statuswire-action@v1
    with:
      services: stripe github npm
```

Put it first in the job. It never fails your build unless you ask. [statuswire-action](https://github.com/boffti/statuswire-action) has the recipes, such as stopping before a deploy.

### From Claude or another AI assistant

[Get the plugin](https://claude.ai/plugins/id/7eea8ed1-8491-4851-bdeb-684f65c70388%40anthropic-plugin-directory?via=directory) in Claude's directory. In Claude Code, version 2.1.275 or later:

```text
/plugin install statuswire --marketplace matangilabs/statuswire-plugin
```

Then ask "our checkout fails, is it us or Stripe?", or "check the services this project depends on". [statuswire-plugin](https://github.com/matangilabs/statuswire-plugin) shows what it can do.

For any other app that takes a remote MCP server, add this address with no authentication:

```text
https://feeds.statuswire.foo/mcp
```

## Is it for you?

Yes, if your work depends on services you do not run: cloud, payments, sign-in, AI, chat. It suits an on-call engineer, an IT desk, or a support team that hears about it first.

It is not a monitor for your own sites, and it never checks whether your app is up. It also knows only what a vendor has said in public. If a vendor has not posted about a problem yet, the wall still shows it as fine.

## Quick start

**Use it now.** [Open the wall](https://app.statuswire.foo). There is nothing to sign up for.

**Run your own.** You need Docker with Compose. In an empty folder:

```bash
curl -fO https://statuswire.foo/compose.yaml
docker compose up -d
```

Then open http://localhost:3080. That is the wall and its own feed service, with badges, logos, the map and an MCP server at one address. There is no account, database or settings file to set up, and nothing is sent to us.

Next: [give it a web address](docs/self-host.md#give-it-a-web-address) · [turn on alerts](docs/self-host.md#alerts) · [back up](docs/self-host.md#back-up-and-restore) · [update](docs/self-host.md#update-it) · [run the wall alone](docs/self-host.md#the-wall-alone) · [build from source](docs/build.md)

## How it works

```mermaid
flowchart LR
    V[Status pages] --> F[Feed service]
    V --> B[Your wall]
    F --> B
    F --> A[Alerts]
    F --> M[Badges, terminal, CI, AI]
```

The wall reads most status pages straight from your browser. The feed service, [statuswire-feeds](https://github.com/boffti/statuswire-feeds), reads all of them on a timer and gives the wall its first paint, plus the few pages a browser may not read. If it stops, the wall says so and reads the vendors itself.

## Trust

- **Reads** public status pages, and nothing in your accounts with those vendors.
- **Stores** your list in your own browser, or, signed in on a copy with accounts, with your organization on that copy's server. No account is needed, and a wall sets no cookies. If you add an alert, the feed service keeps its webhook address, encrypted, and the services it covers.
- **Sends** nothing to this project from a copy you host, unless you point it at the hosted feed service. That service can see which vendors your wall asks about. The command, the Action and the plugin ask it about the services you name.
- **Counts** page views on the hosted sites, without cookies. A copy you run counts nothing unless you turn it on.

[TRUST.md](TRUST.md) lists every connection, every stored key and how long it is kept. It is written for the person who has to approve it.

## Docs

| | |
| --- | --- |
| **Use it** | [What the wall shows](docs/wall.md) · [On a TV](docs/wall-on-a-tv.md) · [Inside other tools](docs/embed-anywhere.md) · [Alerts](docs/alerts.md) · [From a terminal](https://github.com/boffti/statuswire-feeds/blob/main/cli/README.md) · [From an AI assistant](https://github.com/boffti/statuswire-feeds/blob/main/docs/mcp.md) |
| **Host it** | [With its own feed service](docs/self-host.md) · [The wall alone](docs/self-host.md#the-wall-alone) · [Settings](docs/settings.md) · [Accounts](docs/self-host-accounts.md) |
| **Build on it** | [From source](docs/build.md) · [How it is deployed](docs/deploy.md) · [The open data](https://github.com/boffti/statuswire-feeds/blob/main/docs/api.md) |
| **Check it** | [Trust](TRUST.md) · [Accounts and threats](docs/accounts-threats.md) · [Security](SECURITY.md) |

## The rest of statuswire

| | |
| --- | --- |
| [**statuswire-feeds**](https://github.com/boffti/statuswire-feeds) | The feed service, the open data, the command and the MCP server |
| [**statuswire-action**](https://github.com/boffti/statuswire-action) | The step for GitHub Actions |
| [**statuswire-plugin**](https://github.com/matangilabs/statuswire-plugin) | The plugin for Claude |

## Contributing

The easiest place to start is [a vendor that is missing](CONTRIBUTING.md#add-a-vendor). It begins with one line in a file, and a script finds the feed. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## License

[MIT](LICENSE) covers this project's code. Use it, fork it, host it for your company. Code copied from other projects keeps its own license: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The license does not cover vendor names, logos, or text quoted from their status pages. Those belong to their owners. Showing them here does not mean a vendor endorses statuswire, and statuswire is not affiliated with any of them. Each logo is the icon the vendor's own website gives browsers, [collected into statuswire-feeds](https://github.com/boffti/statuswire-feeds/blob/main/docs/catalogue-data.md#logos) and shown only to say which service is which. If you own one and want it changed or removed, [open an issue](https://github.com/boffti/statuswire/issues/new/choose).
