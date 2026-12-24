# Build it from source

You need Node.js 24 and pnpm.

```bash
git clone https://github.com/boffti/statuswire.git
cd statuswire
pnpm install
pnpm dev
```

Open http://localhost:3500. [Settings](settings.md) has what you can set when you build.

## A production build

```bash
pnpm build
pnpm start
```

`pnpm start` prints a warning about `output: standalone` and serves the wall all the same. The build also writes the self-contained server that the Docker image runs ([self-host.md](self-host.md)).

## Plain files, with no server

`pnpm build:static` writes the wall as plain files into `out/`, for a server with no Node process. That build has no relay, so a pasted custom feed that refuses browsers shows as could not be read.

Any static host works with the `out/` folder. `public/_headers` sets the security headers Cloudflare sends with each file: every page is sent with `X-Frame-Options: DENY`, except `/embed`, which is sent with `Content-Security-Policy: frame-ancestors *` so other sites can frame it. A host that does not read `_headers` sends those headers only if you set them there.

## On your own Cloudflare account

The Worker name, domain, database and sender in `wrangler.jsonc` are this project's own.

- **With accounts:** use `server/wrangler.jsonc`. [self-host-accounts.md](self-host-accounts.md) has the steps.
- **Without accounts:** remove `main`, `compatibility_flags`, `run_worker_first`, `d1_databases`, `ratelimits`, `vars` and `observability` from `wrangler.jsonc`, put in your own name and domain, then run `pnpm build:static` and `pnpm exec wrangler deploy`.

Wrangler comes with `pnpm install` and asks you to sign in the first time. [deploy.md](deploy.md) says how the project's own hosted wall is deployed.
