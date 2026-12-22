# Run the dashboard in Docker

The image is a multi-stage build (Next.js standalone output), runs as the
non-root `node` user, and has a health check. Nothing is fetched during the
build except the dependencies in `pnpm-lock.yaml` (`--frozen-lockfile`), the
pinned pnpm version from `package.json` (via corepack), and the Geist font
files, which `next build` downloads from Google Fonts. Next.js telemetry is
off (`NEXT_TELEMETRY_DISABLED=1`) in both the build and the running image.

## The two commands

```sh
docker build --build-arg NEXT_PUBLIC_FEEDS_URL=https://feeds.example.com -t statuswire .
docker run -d --name statuswire -p 3000:3000 statuswire
```

Open http://localhost:3000.

## Setting the feed service address

`NEXT_PUBLIC_FEEDS_URL` is a `NEXT_PUBLIC_` variable, so Next.js inlines it into
the client bundle at build time. Pass it as a build argument as above; if you omit the argument the wall uses no feed service and reads every vendor from the browser. Setting
it with `docker run -e` has no effect. To change the address, rebuild.

`WALL_URL`, also a build argument, is the address people open the wall at, used in the preview chat apps show for a
shared link. It defaults to `http://localhost:3000`: pass `--build-arg WALL_URL=https://status.example` for yours.
(Making it a runtime setting would need a code change, for example reading it
on the server and handing it to the client.)

## Runtime settings

| Variable   | Default   | Meaning                          |
| ---------- | --------- | -------------------------------- |
| `PORT`     | `3000`    | Port the server listens on       |
| `HOSTNAME` | `0.0.0.0` | Interface the server binds to    |

Use `-p 8080:3000` to change the host port, or `-e PORT=8080 -p 8080:8080`
to change the container port. The health check follows `PORT`.

## Pinning the base image by digest

The Dockerfile pins `node:24.23.0-alpine3.23`. For a stricter pin, resolve the
digest and use it in both `FROM` lines:

```sh
docker buildx imagetools inspect node:24.23.0-alpine3.23   # shows Digest: sha256:...
# FROM node:24.23.0-alpine3.23@sha256:<digest>
```
