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
7. **The hosted wall has no accounts.** A wall lives in your browser.
8. **Everything is in the public repos under MIT**, including what runs the hosted version.

## What it reads

- **Vendor status pages.** For each vendor on your wall, your browser asks the vendor's own status page for its public feed or data file, and reads it again about every two minutes while the page is open.
- **Your wall settings**, from your browser's own storage.

The dashboard has no login and takes no credentials.

## What it stores

Everything is in your browser's `localStorage`, on your device. The code sets no cookies, and the server stores nothing about you.

| Key | What it holds |
| --- | --- |
| `statuswire:v1` | The vendors on your wall, any custom feeds you pasted, hidden parts and your order |
| `statuswire:theme` | Light or dark, if you chose |
| `statuswire:rail` | Whether the side rail is open |
| `statuswire:notify` | Whether you turned on browser notifications |
| `statuswire:seen` | The time you last had the wall open |

None of these expire. They go away when you clear the site's data.

Browser notifications are drawn by your browser from what is already on the page. Nothing is sent to a push service.

## What it sends, and to where

| Connection | Goes to | What it carries |
| --- | --- | --- |
| The page itself | The host that serves the dashboard | Normal web requests: your IP address and browser details. Fonts come from this same host. |
| Vendor feeds | Each vendor's own status page, straight from your browser | A plain GET request. The vendor sees your IP address and browser details. |
| The relay, `/api/feed`, only in the server build | The host that serves the dashboard | The address of a feed. Used when a vendor's page refuses to be read by a browser, and for a custom feed that could not be read directly. The server fetches it and passes the answer back. |
| A feed service, only if `NEXT_PUBLIC_FEEDS_URL` was set when the dashboard was built | The address that was set | Two kinds of GET request. One asks for the state of every vendor in the catalogue, when the wall loads and on each refresh. The other asks for one vendor's last 30 days, for a catalogue vendor whose page refuses browsers or could not be read just now, and the vendor id is sent in its address. A pasted custom feed is never sent. The first request does not say which services are on your wall. The second request does tell that host that this vendor is on your wall. That host sees your IP address and browser details. The hosted wall sets it to `feeds.statuswire.foo`. |
| Vendor logos | `icons.duckduckgo.com` | The domain of each service on your wall, including the domain of a custom feed. |

Every outside address written in the source is listed in [`outbound.json`](outbound.json) with what it is for. `pnpm check` fails if the source names an address that is not on that list, so a new connection cannot be added without changing the list.

To see for yourself, open your browser's developer tools, go to the Network tab and reload. The table above should be everything you see.

## When you build it yourself

These are done by tools, not by statuswire's code.

- `pnpm install` downloads packages from the npm registry.
- `next build` downloads the font files from Google Fonts once and bundles them. Your visitors' browsers do not contact Google. ([Next.js docs](https://nextjs.org/docs/app/api-reference/components/font))
- `next dev` and `next build` send anonymous usage data to the Next.js project unless you set `NEXT_TELEMETRY_DISABLED=1`. ([Next.js telemetry](https://nextjs.org/telemetry))

## Reporting a problem

See [SECURITY.md](SECURITY.md).
