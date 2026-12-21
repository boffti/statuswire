// Run: node --experimental-strip-types --no-warnings lib/alerts.check.ts
// Alerts in the browser: a sign-in answer is used only when its state matches the one this tab kept, the stop link's
// hash is read exactly, damaged storage reads as nothing, and the consent pages ask for the webhook scope only.
import assert from "node:assert/strict";
import { authorizeUrl, newState, parseKept, parseStop, readReturn, redirectUri, sameVendors } from "./alerts.ts";

// State: 32 random bytes, base64url, different each time.
const s = newState();
assert.match(s, /^[A-Za-z0-9_-]{43}$/);
assert.notEqual(s, newState());

// The sign-in answer.
const kept = JSON.stringify({ state: "abc", provider: "slack", vendors: ["github", "stripe"], wall: "w1" });
assert.equal(readReturn("", kept), null, "no code and no error: not a sign-in answer");
assert.equal(readReturn("?wall=w1", kept), null);
assert.deepEqual(readReturn("?code=c1&state=abc", kept), { provider: "slack", code: "c1", vendors: ["github", "stripe"], wall: "w1" });
const refused = (r: ReturnType<typeof readReturn>) => !!r && "error" in r && /not started in this tab/.test(r.error);
assert.ok(refused(readReturn("?code=c1&state=abd", kept)), "a state that does not match is refused");
assert.ok(refused(readReturn("?code=c1", kept)), "a missing state is refused");
assert.ok(refused(readReturn("?code=c1&state=abc", null)), "nothing kept in this tab: refused");
assert.ok(refused(readReturn("?code=c1&state=abc", "{bad json")));
assert.ok(refused(readReturn("?code=c1&state=", JSON.stringify({ state: "", provider: "slack", vendors: [] }))), "an empty state never matches");
assert.ok(refused(readReturn("?code=c1&state=abc", JSON.stringify({ state: "abc", provider: "teams", vendors: [] }))));
const denied = readReturn("?error=access_denied&state=abc", kept);
assert.ok(denied && "error" in denied && /^Slack was not given permission/.test(denied.error));
assert.ok(refused(readReturn("?error=access_denied&state=zzz", kept)), "an error with the wrong state is refused too");

// The stop link.
assert.deepEqual(parseStop("#stop=a1b2.Zx_-9"), { id: "a1b2", key: "Zx_-9" });
assert.equal(parseStop("#stop=a1b2"), null);
assert.equal(parseStop("#stop=.key"), null);
assert.equal(parseStop("#stop=a.b.c"), null);
assert.equal(parseStop("#w=abc"), null);
assert.equal(parseStop(""), null);
assert.equal(parseStop("#stop=a1<b.key"), null);

// Storage: damaged, the wrong shape, or entries without an id and key read as nothing; good entries are kept as stored.
const good = { id: "s1", manage: "m1", hint: "hooks.slack.com …x9Qa", kind: "slack", channel: "#ops", vendors: ["github"], wall: "w1" };
assert.deepEqual(parseKept(null), []);
assert.deepEqual(parseKept("{not json"), []);
assert.deepEqual(parseKept('{"id":"s1"}'), []);
assert.deepEqual(parseKept(JSON.stringify([good, null, 4, { id: "s2" }, { manage: "m3" }])), [good]);
assert.deepEqual(parseKept(JSON.stringify([{ id: "s4", manage: "m4", kind: "json" }])), [{ id: "s4", manage: "m4", kind: "json", hint: "", vendors: [] }]);

// The consent pages: the webhook scope only, the redirect back to /alerts, and the state.
const slack = new URL(authorizeUrl("slack", "123.456", redirectUri("https://app.example"), "st"));
assert.equal(slack.origin + slack.pathname, "https://slack.com/oauth/v2/authorize");
assert.deepEqual(Object.fromEntries(slack.searchParams), { client_id: "123.456", scope: "incoming-webhook", redirect_uri: "https://app.example/alerts", state: "st" });
const discord = new URL(authorizeUrl("discord", "789", redirectUri("http://localhost:3500"), "s&t"));
assert.equal(discord.origin + discord.pathname, "https://discord.com/oauth2/authorize");
assert.deepEqual(Object.fromEntries(discord.searchParams), { response_type: "code", client_id: "789", scope: "webhook.incoming", redirect_uri: "http://localhost:3500/alerts", state: "s&t" });

assert.ok(sameVendors(["a", "b"], ["b", "a"]));
assert.ok(!sameVendors(["a", "b"], ["a"]));
assert.ok(!sameVendors(["a", "b"], ["a", "c"]));

console.log("alerts: all checks passed. A sign-in answer is used only with this tab's state; the stop hash, storage and consent addresses are read and built exactly");
