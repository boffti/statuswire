// Page-view counting for the hosted sites, switched on at build time by two variables that do not depend on each other:
// NEXT_PUBLIC_CF_ANALYTICS_TOKEN (Cloudflare Web Analytics) and NEXT_PUBLIC_GOATCOUNTER_URL (a GoatCounter count endpoint).
// With neither set this renders nothing, so a build of your own loads and sends nothing. TRUST.md says what each one collects.
// ponytail: createElement rather than JSX, so analytics.check.ts can render it under Node's type stripping.
import { createElement as h, Fragment } from "react";

// skipPath: a regular expression for page paths that must load neither script. The wall passes its embed's paths, so a
// wall shown inside someone else's site never counts their visitors. One static build serves /embed from the same
// layout, so with skipPath the scripts are added by a short inline script that checks the path first.
type Props = { cfToken?: string; goatcounterUrl?: string; skipPath?: string };

// The pages the layout counts nothing on: the embed (someone else's site and visitors), and the sign-in, welcome, setup,
// invitation and account settings pages (about one person; the sign-in link and invitation pages are opened with a
// secret in their address). /account and /members send on to the settings.
export const NOT_COUNTED = "/(embed|sign-in|sign-in/link|welcome|account|members|setup|invitation|settings/(profile|devices|organizations|general))(/|\\.html)?$";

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
  skipPath,
}: Props) {
  const cf = cfOk(cfToken);
  const gc = gcOk(goatcounterUrl);
  if (!cf && !gc) return null;
  const cfTag = { type: "module", src: "https://static.cloudflareinsights.com/beacon.min.js", "data-cf-beacon": JSON.stringify({ token: cfToken }) };
  const gcTag = { async: "", src: "https://gc.zgo.at/count.js", "data-goatcounter": goatcounterUrl, "data-goatcounter-settings": '{"title":""}' };
  if (skipPath) {
    const tags = JSON.stringify([cf && cfTag, gc && gcTag].filter(Boolean));
    // Every < is escaped, so nothing in a value can close this script tag. They only appear inside string literals.
    const js = `if(!new RegExp(${JSON.stringify(skipPath)}).test(location.pathname))for(const a of ${tags}){const s=document.createElement("script");for(const k in a)s.setAttribute(k,a[k]);document.body.appendChild(s)}`;
    return h("script", { dangerouslySetInnerHTML: { __html: js.replace(/</g, "\\u003c") } });
  }
  // Both snippets as their docs give them: developers.cloudflare.com/web-analytics/get-started/web-analytics-spa
  // and goatcounter.com/help/start. Page views only. One change: GoatCounter sends the tab title by default, and the wall
  // writes the name of a service with an open incident there, so the title is sent empty (goatcounter.com/help/js).
  return h(
    Fragment,
    null,
    cf && h("script", cfTag),
    gc && h("script", { ...gcTag, async: true }),
  );
}
