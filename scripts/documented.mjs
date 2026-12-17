// The one exception to robots.txt. An address robots.txt disallows may still be read when the vendor itself
// documents or links it for machine reading. Two cases, and no others:
// - Atlassian Statuspage: /api/v2/<name>.json, documented on every Statuspage page's own /api page,
//   on a host whose page is a Statuspage page.
// - status.io: /pages/<id>/rss, when that same host's own page links it as its feed.
// Everything else follows robots.txt. The page itself must be one robots.txt allows: the finder passes no HTML
// otherwise, so a site that disallows everything gets no exception.

// A Statuspage page names Atlassian Statuspage in its footer and loads its subscription forms from statuspage.io.
// A status.io page also has "statuspage" in its stylesheet paths, so the bare word is not enough.
export const isStatuspage = (html) => /(?:\.|\/\/)statuspage\.io\/|atlassian\.com\/software\/statuspage/i.test(html);

// Every same-site address the page links to with <a href> or <link href>.
export function pageLinks(html, origin) {
  const out = new Set();
  for (const m of html.matchAll(/<(?:a|link)\s[^>]*href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1].replaceAll("&amp;", "&"), origin);
      if (u.origin === origin) out.add(u.href);
    } catch {}
  }
  return out;
}

// `url` is the address robots.txt disallows. `page` is the vendor's own status page as fetched: its origin and HTML.
export function vendorDocumented(url, page) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!page?.html || u.origin !== page.origin || u.search || u.hash) return false;
  if (/^\/api\/v2\/[a-z_]+\.json$/.test(u.pathname)) return isStatuspage(page.html);
  if (/^\/pages\/[0-9a-f]{24}\/rss$/.test(u.pathname)) return pageLinks(page.html, page.origin).has(u.href);
  return false;
}
