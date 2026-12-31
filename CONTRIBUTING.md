# Contributing

Pull requests are welcome. A new vendor is the easiest place to start.

Found a security problem? Do not open an issue or a pull request. Follow [SECURITY.md](SECURITY.md).

## Run it

You need Node.js 24 and pnpm.

```bash
git clone https://github.com/boffti/statuswire.git
cd statuswire
pnpm install
pnpm dev             # the wall, at http://localhost:3500
```

[docs/build.md](docs/build.md) has the other builds, and [docs/settings.md](docs/settings.md) the settings.

There are two repos: this dashboard, and [statuswire-feeds](https://github.com/boffti/statuswire-feeds), the service that reads every vendor and publishes the result for everyone. `site/` here is the project's own landing page, at statuswire.foo. It is a second Next.js app that reuses the dashboard's components, and it is not needed to run statuswire.

## Check it

Before you open a pull request:

```bash
npx next typegen     # writes the route types the next command needs
npx tsc --noEmit
pnpm check
pnpm lint
```

GitHub runs these checks again, except the type check, which is part of the build there. It also builds the wall and the landing page, and runs the account tests. To run the account tests yourself you need Google Chrome, and a network that lets you reach `challenges.cloudflare.com`: `pnpm test:accounts`.

## Add a vendor

A script builds the catalogue, so adding a vendor starts with one line. Correcting one works the same way.

1. Add a row to [`scripts/candidates.csv`](scripts/candidates.csv): `Name,domain.com,Category`. Add the status host as a fourth column if it is not `status.<domain>`. Where the feed sits at an address the finder cannot guess, give the feed's full address as the fourth column instead, and the status page's address as a fifth if it is somewhere else.
2. Run the finder. It locates the feed, checks that it answers, and rewrites `lib/catalog.json`:

   ```bash
   node scripts/build-catalog.mjs
   ```

3. Give each new vendor the next free number in [`lib/numbers.json`](lib/numbers.json). View links hold these numbers, so a number is never changed or given to another vendor, and a removed vendor keeps its line. `pnpm check` fails if a catalogue vendor has no number.
4. Open a pull request with the three files. The hosted reader in [statuswire-feeds](https://github.com/boffti/statuswire-feeds) keeps its own copy of `lib/catalog.json`, so copy the new `lib/catalog.json` and `lib/numbers.json` there in a pull request of its own. Its copy of `lib/numbers.json` is the one that counts, and `pnpm check` here compares the two when that repo sits next to this one. CI compares every pull request here with statuswire-feeds' `main`, so merge that one first. The same goes for a change to `lib/adapters.ts` or to how `lib/parse.ts` reads a feed.
5. In statuswire-feeds, run `pnpm logos` to collect the new vendor's logo (it reads only vendors that have none yet), look at the new file in `logos/`, and add `logos/` and `lib/logos.json` to that pull request. A vendor it finds nothing for shows letters on the wall. The vendor needs a profile there too: [its CONTRIBUTING.md](https://github.com/boffti/statuswire-feeds/blob/main/CONTRIBUTING.md#add-a-vendor) has every step.

To check a few rows without rewriting anything, name them: `node scripts/build-catalog.mjs "Name" "Other name"`.

Vendors that the finder could not match are listed in `scripts/catalog-report.txt` after each run, in three groups: status.io pages with a feed that `robots.txt` forbids and the page does not link, Statuspage pages with feeds switched off that still publish a JSON summary, and the rest.

The finder follows each site's `robots.txt`, with one exception: an address the vendor itself documents or links for machine reading, such as a Statuspage site's `/api/v2/` JSON or the RSS feed a status.io page links. See [How vendor pages are read](TRUST.md#how-vendor-pages-are-read).

## Keep the trust page true

[TRUST.md](TRUST.md) says what statuswire reads, stores and sends. A change that adds to any of these must update it in the same pull request. A new outside address also goes in [`outbound.json`](outbound.json), with what it is for; `pnpm check` fails without it.

The pull request form asks about this. Keep a pull request to one change, and say what it does in a sentence or two.
