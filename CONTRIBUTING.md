# Contributing

Pull requests are welcome. A new vendor is the easiest place to start.

Found a security problem? Do not open an issue or a pull request. Follow [SECURITY.md](SECURITY.md).

## Run it

You need Node.js 24 and pnpm. [Quick start](README.md#quick-start) has the commands. `pnpm dev` serves the wall at http://localhost:3500.

## Check it

Before you open a pull request:

```bash
npx next typegen     # writes the route types the next command needs
npx tsc --noEmit
pnpm check
pnpm lint
```

GitHub runs these checks again, except the type check, which is part of the build there. It also builds the wall and the landing page, and runs the account tests. To run the account tests yourself you need Google Chrome: `pnpm test:accounts`.

## Add or correct a vendor

Vendors are rows in [`scripts/candidates.csv`](scripts/candidates.csv), and a script builds the catalogue from them. [Add a vendor](README.md#add-a-vendor) has the steps. Logos, and the service that reads the vendors, are in [statuswire-feeds](https://github.com/boffti/statuswire-feeds).

## Keep the trust page true

[TRUST.md](TRUST.md) says what statuswire reads, stores and sends. A change that adds to any of these must update it in the same pull request. A new outside address also goes in [`outbound.json`](outbound.json), with what it is for; `pnpm check` fails without it.

The pull request form asks about this. Keep a pull request to one change, and say what it does in a sentence or two.
