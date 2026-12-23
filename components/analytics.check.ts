// Run: node --experimental-strip-types --no-warnings components/analytics.check.ts
// The page-view counters appear only when their build-time variable is set and well formed. With neither, nothing at all.
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Analytics, NOT_COUNTED } from "./analytics.ts";

delete process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;
delete process.env.NEXT_PUBLIC_GOATCOUNTER_URL;
const html = (props: { cfToken?: string; goatcounterUrl?: string; skipPath?: string } = {}) => renderToStaticMarkup(h(Analytics, props));
const CF = "static.cloudflareinsights.com/beacon.min.js";
const GC = "gc.zgo.at/count.js";

// Neither variable: not a byte.
assert.equal(html(), "");
assert.equal(html({ cfToken: "", goatcounterUrl: "" }), "");

// The variables are read when no props are given.
process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN = "testtoken123";
assert.ok(html().includes(`data-cf-beacon="{&quot;token&quot;:&quot;testtoken123&quot;}"`), html());
assert.ok(!html().includes(GC));
delete process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

// Cloudflare alone, with its token passed through.
const cf = html({ cfToken: "abc123" });
assert.ok(cf.includes(`<script type="module" src="https://${CF}" data-cf-beacon="{&quot;token&quot;:&quot;abc123&quot;}">`), cf);
assert.ok(!cf.includes(GC));

// GoatCounter alone, with its endpoint passed through.
const gc = html({ goatcounterUrl: "https://example.goatcounter.com/count" });
assert.ok(gc.includes(`src="https://${GC}"`) && gc.includes(`data-goatcounter="https://example.goatcounter.com/count"`), gc);
// The tab title can name a service on the wall, so GoatCounter is told to send it empty.
assert.ok(gc.includes(`data-goatcounter-settings="{&quot;title&quot;:&quot;&quot;}"`), gc);
assert.ok(!gc.includes(CF));

// Both at once.
const both = html({ cfToken: "abc123", goatcounterUrl: "https://example.goatcounter.com/count" });
assert.ok(both.includes(CF) && both.includes(GC), both);

// Anything that is not a plain https address, or a token with odd characters, renders nothing.
for (const goatcounterUrl of ["http://example.goatcounter.com/count", "javascript:alert(1)", "//example.goatcounter.com/count", "example.goatcounter.com/count", "https://user:pw@example.goatcounter.com/count", "not a url"])
  assert.equal(html({ goatcounterUrl }), "", goatcounterUrl);
for (const cfToken of ['abc"}', "abc 123", "<x>"]) assert.equal(html({ cfToken }), "", cfToken);

// With skipPath: one inline script that adds the same tags, unless the page's path matches. Run it against a fake page.
const skip = (pathname: string, props: { cfToken?: string; goatcounterUrl?: string }) => {
  const out = html({ ...props, skipPath: NOT_COUNTED });
  const m = out.match(/^<script>([\s\S]*)<\/script>$/);
  assert.ok(m, out);
  const added: Record<string, string>[] = [];
  const document = { createElement: () => { const a: Record<string, string> = {}; return { setAttribute: (k: string, v: string) => (a[k] = v), a }; }, body: { appendChild: (s: { a: Record<string, string> }) => added.push(s.a) } };
  new Function("location", "document", m[1])({ pathname }, document);
  return added;
};
for (const p of ["/embed", "/embed/", "/embed.html", "/sub/embed", "/sign-in", "/sign-in/link", "/sign-in/link.html", "/welcome", "/account/", "/members", "/setup", "/invitation", "/invitation/", "/invitation.html", "/settings/profile", "/settings/devices", "/settings/organizations", "/settings/general", "/settings/members", "/settings/members/", "/settings/profile.html"]) assert.deepEqual(skip(p, { cfToken: "abc123", goatcounterUrl: "https://example.goatcounter.com/count" }), [], p);
const onWall = skip("/", { cfToken: "abc123", goatcounterUrl: "https://example.goatcounter.com/count" });
assert.deepEqual(onWall[0], { type: "module", src: `https://${CF}`, "data-cf-beacon": '{"token":"abc123"}' });
assert.equal(onWall[1].src, `https://${GC}`);
assert.equal(onWall.length, 2);
assert.deepEqual(skip("/embedded", { cfToken: "abc123" }).length, 1);
for (const p of ["/catalog", "/walls", "/map", "/activity", "/alerts", "/accounts", "/settings", "/walls/settings", "/invitations"]) assert.equal(skip(p, { cfToken: "abc123" }).length, 1, p);
// Nothing in a value can close the script tag.
assert.ok(!html({ goatcounterUrl: "https://example.goatcounter.com/</script><x>", skipPath: "/embed$" }).slice(8, -9).includes("<"));
assert.equal(html({ skipPath: "/embed$" }), "");

console.log("analytics: all checks passed");
