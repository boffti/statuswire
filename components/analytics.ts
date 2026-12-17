// Page-view counting for the hosted sites, switched on at build time by two variables that do not depend on each other:
// NEXT_PUBLIC_CF_ANALYTICS_TOKEN (Cloudflare Web Analytics) and NEXT_PUBLIC_GOATCOUNTER_URL (a GoatCounter count endpoint).
// With neither set this renders nothing, so a build of your own loads and sends nothing. TRUST.md says what each one collects.
// ponytail: createElement rather than JSX, so analytics.check.ts can render it under Node's type stripping.
import { createElement as h, Fragment } from "react";

type Props = { cfToken?: string; goatcounterUrl?: string };

// Cloudflare's site token. Anything other than letters, digits, - and _ is a typo, and renders nothing.
const cfOk = (token?: string): token is string => !!token && /^[\w-]+$/.test(token);

// GoatCounter's count endpoint goes into an attribute, so only a plain https address is let through.
function gcOk(url?: string): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function Analytics({
  cfToken = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN,
  goatcounterUrl = process.env.NEXT_PUBLIC_GOATCOUNTER_URL,
}: Props) {
  const cf = cfOk(cfToken);
  const gc = gcOk(goatcounterUrl);
  if (!cf && !gc) return null;
  // Both snippets as their docs give them: developers.cloudflare.com/web-analytics/get-started/web-analytics-spa
  // and goatcounter.com/help/start. Page views only. One change: GoatCounter sends the tab title by default, and the wall
  // writes the name of a service with an open incident there, so the title is sent empty (goatcounter.com/help/js).
  return h(
    Fragment,
    null,
    cf && h("script", { type: "module", src: "https://static.cloudflareinsights.com/beacon.min.js", "data-cf-beacon": JSON.stringify({ token: cfToken }) }),
    gc && h("script", { async: true, src: "https://gc.zgo.at/count.js", "data-goatcounter": goatcounterUrl, "data-goatcounter-settings": '{"title":""}' }),
  );
}
