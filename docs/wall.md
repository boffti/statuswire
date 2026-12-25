# What the wall shows

The wall lists the services you pick and what each one's own status page says. It opens with six popular vendors; **Catalog** changes the list. This page covers what is on it. [Putting the wall on a TV](wall-on-a-tv.md) and [Putting the wall inside other tools](embed-anywhere.md) cover where it can go.

## Tiles

The wall fills the screen with no scrolling at any size. Full-screen mode hides everything but the status.

**A quiet service** shows its record: how long it has been quiet, its last incident and how long incidents there usually take.

**Its parts.** For most vendors the tile also shows which parts are affected, "39 of 479 parts affected", with the names. This comes from the vendor's summary file, where they publish one.

**The first hour after an incident closes,** the tile says how long ago it was resolved and how long it took. The stages stay on the tile, ending on resolved.

**An incident left open for more than three days** is marked long-running. It stays on an ordinary tile with a red label, is listed apart in the side panel, draws as a thin red line on the timelines, and is not counted in the header.

## Incident cards

Open incidents rise to the top as large cards. Each shows the latest update as the vendor wrote it, its stage (investigating, identified, monitoring, resolved) and how long since they last posted.

Cards keep a compact height and wrap onto more rows when there are many. Past 60% of the screen they scroll.

## Seven days on one line

A shared timeline lays every vendor's incidents on one track, so you can see when several went down together.

## When several services name the same provider

Vendors often say in their own incident text that a provider is involved. When services on a wall open incidents within an hour of each other, and at least two of them name the same one (Cloudflare, an AWS region, Azure, Google Cloud, Fastly, Akamai or Okta), the wall says so.

- **The provider is on the wall with an open incident.** Its card shows "Named by", a stack of logos and a count: every other service with an open incident that names it, on the wall or anywhere in the catalogue.
- **Otherwise** those services share one card under the provider's name and logo, with the line "5 of your services name Cloudflare in incidents that started within 42 minutes of each other" and one row per service.

Only services whose own incident text names the provider join the card. A service with an incident in the same hour that names nothing keeps its own card. Hovering the logos lists each service and its incident title.

Services not on the wall come from the feed service's snapshot the wall already reads. It has incident titles only, so a service that names the provider only in an update is not counted. A wall without a feed service counts its own services only.

The wall reports what the vendors wrote and when. It does not say what caused what. It reads nothing new for this: only the incidents already on the wall.

## Your list

Without an account, your walls live in your browser. There is nothing to sign up for, and no server keeps the list, unless you set up an [alert](alerts.md): the feed service then keeps the services it covers. Accounts are optional: a copy you host can [turn them on](self-host-accounts.md), and sign-up on the hosted wall is closed.

**Signed in, your walls are the same on every computer.** On a copy in Accounts mode they belong to the organization you have open, and everyone in it sees the same walls. Opening another organization shows its walls instead.

- **Walls you made before signing in** are not uploaded by themselves. The wall asks whether to copy them. After "Not now", the Walls page keeps a Copy button. Either way they stay in this browser, and show again when you sign out.
- **Who can change them.** The Owner, Admins and Members add, change and delete walls. A Viewer looks at them. Deleting a wall deletes it for everyone in the organization.
- **A change made elsewhere** shows when you open the page, when you come back to it, and within about 5 minutes on a screen left open. If two people change one wall at the same time, both changes are kept; where they changed the same thing, the last one saved stays.
- **Without a connection** the wall still shows and can be changed. A line at the bottom says the changes are not saved yet, and they are sent when the server can be reached.
- **Which wall is on the screen** is each browser's own choice.

In **Catalog**, search by name or browse by category. Every entry was checked to return a working feed. You can also paste any RSS or Atom status feed of your own.

**Get view link** copies a link that shows your wall to someone else, read-only. The list of services, with the parts you chose of them, is in the link itself, after the `#`, which browsers never send to a server.

**Copy embed code** puts a read-only wall inside another page, and **Copy badge** in a service's detail copies a Markdown status badge for a README. [Both are here](embed-anywhere.md).

## Where the data comes from

statuswire reads the feeds vendors already publish. It does not scrape pages or guess at outages from user reports.

- **Feeds** give the incident history. The browser reads most of them directly.
- **The relay** (`/api/feed`) fetches the feeds that refuse cross-site requests. It stores nothing. It exists only in the server build, not in `pnpm build:static`.
- **A feed service**, if the wall was built with one, gives the first paint and stands in for pages a browser cannot read. [Settings](settings.md#a-feed-service) has the details.

The hosted copies count page views, with no cookies. A copy you build counts nothing unless you turn it on. [TRUST.md](../TRUST.md) lists every connection.
