# Putting the wall inside other tools

A wall can sit inside another page: a wiki, an intranet page, a dashboard or a sign. It shows the catalogue services on your wall, read-only and in wall mode, and fits any frame from 320 by 240 up without scrolling.

## Get your embed link

1. Open your own wall. (While you are looking at someone else's view link, the menu has no embed option.)
2. Open the ⋯ menu and select **Copy embed code**. It is greyed out until the page has loaded your wall from this browser, which takes a moment after the page opens.
3. A message says how many services it holds. Where you chose parts of a service, only those count, as on your wall. Feeds you pasted yourself are not in it.

<img src="embed-menu.png" alt="The wall's ⋯ menu open at the top right, with Get view link and Copy embed code as its first two items, above Notify me about incidents, Side panel, Theme and Wall mode" width="600" />

What you copied is an `<iframe>`:

```html
<iframe src="https://app.statuswire.foo/embed#w=<code>" title="statuswire" style="width:100%;aspect-ratio:16/9;border:0" allow="screen-wake-lock" loading="lazy"></iframe>
```

`<code>` here stands for your wall's code: the real one is in what the app copies, so paste that rather than this example. On your own copy of statuswire the address starts with your own host instead.

Paste that whole `<iframe>` into any web page or intranet page that accepts HTML. It fills the width it is given, 16 by 9.

<img src="embed-in-a-page.png" alt="A plain dark web page titled Team status, with a short paragraph and below it the embedded wall: an open Cloudflare incident across the top and tiles for Claude, GitHub, OpenAI, Slack and Vercel" width="600" />

An embedded wall inside an ordinary page, 720 pixels wide.

Some tools want only the address. The **embed link** is the part inside `src="…"`: `https://app.statuswire.foo/embed#w=<code>`. The code after `#` is your wall. Every tool below takes either the `<iframe>` or the embed link.

`/embed` is the only address of the wall that other sites may show in a frame. A view link (`/#w=<code>`) or `?wall` address shows a blank frame or an error inside another tool, so always use the embed link there.

If the frame shows "This embed has no wall in its link" or another message instead of the wall, the tool lost or changed the part after `#`. Copy the embed code again and paste it exactly as it is.

## In other tools

Each section is what that tool's own help page says, linked with the date it was read. The steps were not tried inside the tools themselves.

### Notion

1. On a new line, type `/embed`, or select **+** in the left margin and choose **Embed**.
2. Paste the embed link, the address starting with `https`.
3. Hover over the embed and drag its sides to resize it.

Notion's help says that pretty much any online content can be embedded, and that it embeds through a service called Iframely. It also says that "Iframely and the embedded app may receive the IP address of the content's viewers". ([Embeds, bookmarks & link mentions](https://www.notion.com/help/embed-and-connect-other-apps), read 2026-12-18.)

### Confluence Cloud

1. While editing a page, select the macro from the toolbar, or type `/` and keep typing **iFrame** to filter the list, then select the **iFrame** macro.
2. Configure it with the embed link. Atlassian's help page does not name the field the address goes in.
3. Set **Height** and **Width** in pixels if the default size is wrong.

([Insert the iFrame macro](https://support.atlassian.com/confluence-cloud/docs/insert-the-iframe-macro/), read 2026-12-18.)

### SharePoint

1. Edit the page. In the **Toolbox** on the right, select **See all web parts** and choose **Embed**.
2. Select **Edit properties** and paste the whole `<iframe>` into the **Website address or embed code** box. SharePoint's help says a bare address works only for sites with their own embedding service, so use the embed code.

SharePoint embeds only from sites its site collection admin allows. If you see "Embedding content from this website isn't allowed", ask that admin to browse to the root site of the site collection and add `app.statuswire.foo` (or your own host) under **Site settings** > **HTML Field Security** > **Allow contributors to insert iframes only from the following domains**. SharePoint's help also says embedded pages must use HTTPS. ([Embed web part](https://support.microsoft.com/en-us/office/embed-content-on-your-page-using-the-embed-web-part-721f3b2f-437f-45ef-ac4e-df29dba74de8), [Allow or restrict embedding](https://support.microsoft.com/en-us/office/allow-or-restrict-the-ability-to-embed-content-on-sharepoint-pages-e7baf83f-09d0-4bd1-9058-4aa483ee137b), read 2026-12-18.)

### Datadog dashboards

In an **Iframe** widget, enter the embed link as the URL of the page to display.

Through the API, the widget is `{"type": "iframe", "url": "<embed link>"}`. ([Iframe Widget](https://docs.datadoghq.com/dashboards/widgets/iframe/), read 2026-12-18.)

### OptiSigns

OptiSigns' help says the Website app needs the Standard plan or higher.

1. In the OptiSigns portal, go to **Assets** > **Add Asset** > **Apps** and select **Website**.
2. Give it a **Name** and put the embed link in **URL**.
3. Go to **Screens**, select the screen, choose **Asset** under **Content type**, select **Select Asset**, pick the new asset and select **Save**.

The wall reads its vendors again about every two minutes by itself, so the app's **Update Interval** does not need to be short. ([How to Use the Website App](https://support.optisigns.com/hc/en-us/articles/360016382473-How-to-Use-the-Website-App-and-Display-URLs-on-OptiSigns), read 2026-12-18.)

### Rise Vision

1. On the **Presentation** tab, select **+ Add Presentation** and choose the **Web Page Full Screen** template.
2. Select the **Web Page** component and paste the embed link into **Web Page URL**.
3. Select **Publish** at the top right.

Rise Vision's help says the page must allow embedding in an iframe and must use `https://`, so use the embed link; a view link or `?wall` address refuses to be framed. The wall refreshes itself, so **Refresh Interval** can stay empty. ([Show a Public or Authenticated Web Page](https://help.risevision.com/hc/en-us/articles/14587288751892-Show-a-Public-or-Authenticated-Web-Page), read 2026-12-18.)

### Any digital signage or kiosk browser

A player or kiosk that opens a web address full screen, without a frame, can show the wall itself in wall mode, with `?wall` and a view link. [Putting the wall on a TV](wall-on-a-tv.md) covers that. A player that shows pages inside a frame needs the embed link, as above.

## Badges in a README or wiki

A badge is a small picture of one service's state, for a README or a wiki page.

1. On your wall, select a service's tile to open its detail.
2. Select **Copy badge**. It is there for catalogue services only.
3. Paste the Markdown into a README or any page that shows Markdown.

<img src="embed-copy-badge.png" alt="The detail of the GitHub tile, Operational, with Copy badge in its bottom row between Move later and Status page" width="600" />

The Markdown is an image that links to the vendor's status page:

```markdown
[![GitHub status](https://feeds.statuswire.foo/v1/badge/github.svg)](https://www.githubstatus.com)
```

It shows as:

![GitHub status badge, following the viewer's light or dark setting](https://feeds.statuswire.foo/v1/badge/github.svg)

This one is live, loaded from the feed service.

Where Markdown is not shown, use the image address in HTML:

```html
<a href="https://www.githubstatus.com"><img src="https://feeds.statuswire.foo/v1/badge/github.svg" alt="GitHub status" height="24"></a>
```

The picture comes from statuswire's feed service, `https://feeds.statuswire.foo/v1/badge/<id>.svg`, where `<id>` stands for the service's catalogue id; **Copy badge** puts the real one in. On your own copy it is `/feeds/v1/badge/<id>.svg` under your wall's address. The badge can be about a minute behind the vendor, and longer where the tool showing it, or a proxy in between, keeps its own copy of images. It is a pill 24 pixels tall: the vendor's logo, its name, a coloured dot and one word, **Operational**, **Incident**, **Maintenance** or **Unknown**. Doppler and Instatus have no logo, so their badges start with the name.

### Light and dark

With no options the badge follows the viewer's own light or dark setting on their device, not the colours of the page it sits on. On a page that is always dark, a viewer whose device is set to light sees a light pill. Pin the theme to match the page:

- `https://feeds.statuswire.foo/v1/badge/github.svg?theme=dark` for a dark page: ![GitHub status badge, dark](https://feeds.statuswire.foo/v1/badge/github.svg?theme=dark)
- `https://feeds.statuswire.foo/v1/badge/github.svg?theme=light` for a light page: ![GitHub status badge, light](https://feeds.statuswire.foo/v1/badge/github.svg?theme=light)

### The older flat badge

`https://feeds.statuswire.foo/v1/badge/github.svg?style=flat` is the older two-box badge, 20 pixels tall, with the name on the left and the state on the right. It has no logo and the same colours everywhere, so it takes no `theme`.

![GitHub status, older flat badge](https://feeds.statuswire.foo/v1/badge/github.svg?style=flat)

Any other option, or `theme` together with `style=flat`, is not part of the badge: the feed service answers with one redirect to the plain address (or to the plain `?style=flat` address), and the image still shows.

## Who sees what

**The tool you paste into** holds the whole embed link, including the code after `#`, because you gave it to them. It stores it in the page, dashboard or sign, and anyone who can see that page can copy the link and open the same wall. The code holds only the catalogue services on the wall and the parts chosen of them. Some tools pass the link on to services they use; Notion, for one, embeds through Iframely.

**The code after `#` itself never reaches statuswire's servers.** Browsers do not send that part of an address to any server. The feed service does still learn which catalogue services are on the wall, from the requests described next.

**Each viewer's browser** loads the wall from `app.statuswire.foo`, which sees their IP address and browser details like any web request. The request usually also carries the address of the site showing the embed (the Referer header, often only its domain), so statuswire's hosting can learn which sites embed the wall. The embedded wall then makes the same connections as any wall: it reads each vendor's status page, and asks the feed service for every vendor's state, for the logos of the services it shows, and sometimes for one vendor's history. From the logo and history requests the feed service learns which catalogue services are on that wall. The embedded wall loads no analytics, and it does not read or change any wall saved in the viewer's browser.

**A badge** is loaded from the feed service by whoever views the page it sits in. The feed service sees that request like any web request: the IP address, browser details and, usually, the address of the site the badge is on. Inside a GitHub README, GitHub's help says images pass through its Camo proxy, which hides the viewer's browser details, so the feed service sees GitHub's proxy rather than the viewer ([About anonymized URLs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-anonymized-urls), read 2026-12-18). The logo is drawn inside the badge image itself, so showing a badge makes no other request.

[TRUST.md](../TRUST.md) lists every connection in full.
