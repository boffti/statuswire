<div align="center">

<img src="docs/logo.svg" alt="statuswire" width="300" />

### Every vendor's status page on one wall

Free, open source and self-hostable. No login, no pricing page, no paid tier.

[![License: MIT](https://img.shields.io/badge/license-MIT-34c77b?style=flat-square)](LICENSE)
![350 vendors](https://img.shields.io/badge/vendors-350-34c77b?style=flat-square)
![No login](https://img.shields.io/badge/login-none-34c77b?style=flat-square)
![Next.js 16](https://img.shields.io/badge/Next.js-16-171717?style=flat-square&logo=nextdotjs)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-171717?style=flat-square)

[Quick start](#quick-start) · [Features](#features) · [Add a vendor](#add-a-vendor) · [Architecture](#architecture) · [Roadmap](#roadmap)

<br />

<img src="docs/wall.png" alt="The statuswire wall showing an open OpenAI incident above tiles for Claude, Cloudflare, GitHub, Slack and Vercel" width="100%" />

</div>

<br />

## Why

Your team depends on a few dozen outside services. When something breaks, the first question is "is it us or them?", and answering it means opening a dozen status pages.

Tools that put those pages in one place exist, and they charge $15 to $300 a month for it. statuswire does the same job for free. Pick your vendors, put the wall on a spare monitor, and read the answer from across the room.

## Features

<table>
<tr>
<td width="50%" valign="top">

**A wall built for a spare monitor**

Fills the screen with no scrolling at any size. Open incidents rise to the top as large cards. Full-screen mode hides everything but the status.

</td>
<td width="50%" valign="top">

**350 vendors, each one checked**

Every entry in the catalogue was verified to return a working feed. Search by name, browse by category, or paste any RSS or Atom status feed of your own.

</td>
</tr>
<tr>
<td valign="top">

**Component health, not only incidents**

For most vendors the tile shows which parts are affected: "39 of 479 parts affected", with the names. A quiet vendor shows its record instead: days quiet, last incident, how long it usually takes.

</td>
<td valign="top">

**Seven days on one line**

A shared timeline lays every vendor's incidents on one track, so you can see when several went down together.

</td>
</tr>
<tr>
<td valign="top">

**No account, no tracking**

Your vendor list lives in your browser. There is nothing to sign up for and no server that knows what you watch.

</td>
<td valign="top">

**The vendor's own words**

Each incident shows the latest update as the vendor wrote it, its stage (investigating, identified, monitoring, resolved) and how long since they last posted.

</td>
</tr>
</table>

## Quick start

You need Node.js 20.9 or later and pnpm.

```bash
git clone https://github.com/boffti/statuswire.git
cd statuswire
pnpm install
pnpm dev
```

Open http://localhost:3500. The wall starts with six popular vendors; press **Add services** to choose your own.

For a production build:

```bash
pnpm build
pnpm start
```

### Settings

`NEXT_PUBLIC_FEEDS_URL` is the address of the feed service the wall reads its first paint from. It defaults to `https://statuswire-feeds.boffti.workers.dev`. It is read at build time, so set it before `pnpm build`. A self-hosted install should point it at its own feed service.

## How it works

statuswire reads the feeds vendors already publish. It does not scrape pages or guess at outages from user reports.

```mermaid
flowchart LR
    V[Vendor status pages] -->|RSS, Atom, JSON| B[Your browser]
    V -->|feeds that block browsers| R[Relay route]
    R --> B
    B --> W[The wall]
    L[(Browser storage)] -->|your vendor list| B
```

- **Feeds** give the incident history. Most are read directly by the browser.
- **The relay** (`/api/feed`) fetches the feeds that refuse cross-site requests. It stores nothing.
- **Component health** comes from the vendor's summary file, where they publish one.

## Add a vendor

The catalogue is built by a script, so adding a vendor is one line.

1. Add a row to [`scripts/candidates.csv`](scripts/candidates.csv): `Name,domain.com,Category`. Add the status host as a fourth column if it is not `status.<domain>`.
2. Run the finder. It locates the feed, checks that it answers, and rewrites `lib/catalog.json`:

   ```bash
   node scripts/build-catalog.mjs
   ```

3. Open a pull request with both files.

Vendors that the finder could not match are listed in `scripts/catalog-report.txt` after each run. Many of them publish JSON instead of a feed and need a small adapter; see the roadmap.

## Architecture

There are two repos: this dashboard, and [statuswire-feeds](https://github.com/boffti/statuswire-feeds), a service that reads every vendor once a minute and publishes the result for everyone. The feeds service is live on Cloudflare. The dashboard does not use it yet; it still reads each vendor from the browser.

A map of the stack as it is built today is in [`docs/architecture.html`](docs/architecture.html). Download it and open it in a browser.

## Roadmap

| Status | Item |
| :---: | --- |
| ✅ | No-scroll wall with incident cards, component health and a shared timeline |
| ✅ | Catalogue of 350 verified vendors and a searchable picker |
| 🔜 | Adapters for vendors that publish JSON instead of a feed (Shopify, Salesforce, Microsoft 365 and others) |
| 🔜 | Hosted version at `statuswire.foo` |
| 🔜 | Feeds service: one reader for every vendor, published as plain files |
| 🔜 | Alerts by email, Slack, Teams and Discord |
| 🔜 | Shareable wall links |
| 🔜 | Docker image and a team server with single sign-on, teams and an audit log |

## Contributing

Pull requests are welcome, and a new vendor is the easiest place to start.

Before you open one, run the checks:

```bash
npx tsc --noEmit
node --experimental-strip-types lib/classify.check.ts
```

## License

[MIT](LICENSE). Use it, fork it, host it for your company.

Vendor names and logos belong to their owners. statuswire is not affiliated with any of them.
