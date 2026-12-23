# How this project is deployed

This is for the maintainer of the hosted wall (app.statuswire.foo) and landing page (statuswire.foo). To run your own copy, see [self-host.md](self-host.md), [self-host-accounts.md](self-host-accounts.md) and [build.md](build.md).

## A normal deploy

Merge to `main`. [`ci.yml`](../.github/workflows/ci.yml) runs the checks again, then deploys. It takes about 12 minutes.

The wall and the landing page deploy in separate jobs, so one can fail while the other goes out. If `main` has moved on by the time a job starts, that job does nothing and the newer run deploys.

Both jobs need `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the repo's `production` environment, which should allow the `main` branch only. Without them, as on a fork, they do nothing. The token is given only to the steps that run Wrangler, not to the install or the build.

`pnpm deploy:wall` and `pnpm deploy:site` do the same from your own machine, without the checks before or after. Give them the page-view addresses too, as in [Settings](settings.md#page-views), or the new version counts no page views.

- `pnpm deploy:wall` builds from `wrangler.jsonc` with the hosted feed service, with accounts on and sign-up closed, applies the database migrations, then deploys `out/` as Workers static assets with the accounts Worker (`server/worker.ts`) answering `/api/*` only. It stops if a step fails, and before anything if `wrangler.jsonc` still has the placeholder database id.
- `pnpm deploy:site` deploys the landing page from `site/wrangler.jsonc` and `site/public/_headers`, to statuswire.foo.

## Database changes

The wall's job builds first, then applies the files in `server/migrations` that the database does not have yet, in number order, then deploys the new code.

- Each change must work with the version that is already live. Add first, and remove in a later release.
- Never edit a file that has been applied. Add a new one.
- If a change fails, that change is undone and the deploy stops. The live version stays as it was. Changes before it in the same run stay applied.
- If the changes work but the deploy fails, the old code runs on the new database. Fix the cause and run the job again.

## After a deploy

The wall's job checks that `/`, `/catalog`, `/walls`, `/embed` and `/sign-in` answer, that `/api/health` is well, and that the accounts server is up with sign-up closed. The landing page's job checks its front page.

A failed check does not undo the deploy. The new version stays live until you roll back. If only `/api/sign-in/options` failed, the wall is up and a secret or the database is missing: put it in, then run the job again.

## Roll back

The summary of each run has the version it deployed and the command to go back. From a checkout of this repo, after `pnpm install`:

```bash
pnpm exec wrangler rollback --message "Roll back a bad deploy"                                  # the wall
pnpm exec wrangler rollback --config site/wrangler.jsonc --message "Roll back a bad deploy"    # the landing page
```

This goes back to the version uploaded before the latest one. To choose another, put its version id after `rollback`. In the Cloudflare dashboard it is under **Workers & Pages**, the Worker, **Deployments**. ([Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/))

Then revert the pull request, or the next merge ships the fault again.

A rollback does not change the database.

## Restore the database

Only as a last resort: it loses everything written since the time you pick.

```bash
pnpm exec wrangler d1 time-travel restore DB --timestamp=<time, such as 2026-01-31T09:00:00Z>
```

D1 keeps 30 days on the Workers Paid plan and 7 on the Free plan. The command prints a bookmark that undoes the restore; keep it. ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/))

## Changes that need both repos

The feed service has its own [deploy page](https://github.com/boffti/statuswire-feeds/blob/main/docs/deploy.md). To add a field, deploy it in statuswire-feeds first, then use it here. To remove one, stop using it here first.

## Someone else's pull request

In the repo's Actions settings, require approval for all external contributors; GitHub's default asks only for a person's first contribution. Read the change before you approve its checks, above all `.github/`, `package.json` and `pnpm-lock.yaml`. Its checks have no Cloudflare token. Merging is the approval for production.

## When nobody is around

Nothing deploys without a merge to `main`. The live services keep running.
