// Run: node --experimental-strip-types --no-warnings scripts/email-templates.check.ts
// What every email must keep: the code is easy to find and copy, nothing is loaded or attached, nothing typed by a
// person becomes markup, each email's subject is its own, and every colour has a dark version that can be read.
import assert from "node:assert/strict";
import { esc, PAINT } from "../server/email-parts.ts";
import { type CodeFor, type Email, invitation, signInCode } from "../server/email-templates.ts";
import { LIMITS } from "../server/limits.ts";

const CODE = "482913";
const LINK = "https://app.statuswire.foo/invitation#token=Zk3vQ9xT-hY2mWc7LrB_dN5sPfA8uJeG1oXiKtR6yVw";
const MINUTES = LIMITS.signInCodeSeconds / 60;
const codeEmail = (why: CodeFor, host = "app.statuswire.foo", minutes = MINUTES) => signInCode({ code: CODE, minutes, why, host });
const invite = { url: LINK, from: "sam@statuswire.example", role: "Member", days: LIMITS.invitationSeconds / 86400 };
const codes = (["sign-in", "confirm", "setup"] as const).map((why) => codeEmail(why));
const all = [...codes, invitation(invite)];

// The words a person sees, in order, without the hidden preview line.
const seen = (html: string) => html.replace(/<head>[\s\S]*?<\/head>|<div style="display:none[\s\S]*?<\/div>|<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const tags = (html: string) => html.replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "").match(/<[a-z][^>]*>/g) ?? [];

for (const e of codes) {
  assert.deepEqual(e.text.match(/^\d{6}$/gm), [CODE], `${e.template}: the code has a line of its own in the text`);
  assert.equal(e.html.split(`>${CODE}</p>`).length, 2, `${e.template}: the code is one run of text`);
  for (const part of [e.text, e.html]) assert.deepEqual([...new Set(part.match(/\b\d{4,}\b/g))], [CODE], `${e.template}: no other long number, colours included`);
  for (const words of [e.text, seen(e.html)]) {
    const at = words.indexOf(CODE);
    assert.ok(at < 200, `${e.template}: the code comes early`);
    assert.match(words.slice(Math.max(0, at - 130), at), /\bcode\b/, `${e.template}: "code" is said just before it`);
    assert.ok(words.includes(`${MINUTES} minutes`));
    assert.match(words, /Type it only on app\.statuswire\.foo/);
  }
  assert.match(e.html, new RegExp(`mso-hide:all">${CODE} is your code to `), `${e.template}: the preview line starts with the code`);
  assert.doesNotMatch(e.text + e.html, /https?:|href=/i, `${e.template}: no link`);
}
assert.equal(new Set(all.map((e) => e.subject)).size, all.length, "each email has its own subject");
assert.equal(new Set(all.map((e) => /<h1[^>]*>(.*?)<\/h1>/.exec(e.html)![1])).size, all.length, "and its own heading");

const mail = all.at(-1)!;
assert.deepEqual((mail.html.match(/href="[^"]*"/g) ?? []), [`href="${esc(LINK)}"`], "the invitation has one link");
assert.ok(seen(mail.html).includes(LINK), "and shows its address");
assert.doesNotMatch((mail.text + mail.html).replaceAll(LINK, ""), /https?:/i, "and no other");

for (const e of all) {
  assert.doesNotMatch(e.subject, /\d/, `${e.template}: no number in the subject`);
  assert.doesNotMatch(e.html, /<(img|link|script|svg|iframe|object|video|audio|form|input)\b|\bsrc=|\bsrcset=|\bbackground=|url\(|@import|@font-face|cid:|data:/i, `${e.template}: nothing loaded, nothing attached`);
  assert.ok(Buffer.byteLength(e.html) < 20_000, `${e.template}: ${Buffer.byteLength(e.html)} bytes, far under the 102 KB where Gmail cuts an email`);
  assert.match(e.subject + e.text + e.html, /^[\x00-\x7f]*$/, `${e.template}: ASCII only, which is what SES takes a body to be`);
  assert.doesNotMatch(e.text + seen(e.html), /\b(is|are|do|does|did) not\b.*\?/i, `${e.template}: questions as people say them`);
  assert.match(e.html, />statuswire<!--\[if !mso\]><!--><span aria-hidden="true" class="dot"[^>]*><\/span><!--<!\[endif\]--><\/p>/, `${e.template}: the logo's dot is empty, silent and not for Outlook`);
  assert.match(e.html, /<html lang="en">/);
  assert.match(e.html, /<title>[^<]+<\/title>/);
  assert.equal(e.html.match(/<h1\b/g)?.length, 1, `${e.template}: one h1`);
  for (const t of e.html.match(/<table[^>]*>/g)!) assert.match(t, /role="presentation"/, `${e.template}: a table that is only layout says so`);
  assert.doesNotMatch(e.subject + e.text + seen(e.html), /[\u2013\u2014!\u00b7]/, `${e.template}: plain words`);
  colours(e);
}

// Every colour in a style attribute is matched by a rule for the same property in the dark styles, through a class.
function colours(e: Email) {
  const dark = new Map([...e.html.split("prefers-color-scheme:dark")[1].split("</style>")[0].matchAll(/\.(\w+)\{([a-z-]+):[^}]+ !important\}/g)].map((m) => [m[1], m[2]]));
  for (const t of tags(e.html)) {
    const style = attr(t, "style");
    const has = [...style.matchAll(/(?:^|;)([a-z-]*color):([^;]+)/g)];
    const covered = attr(t, "class").split(" ").map((c) => dark.get(c));
    for (const [, property, value] of has) assert.ok(covered.includes(property), `${e.template}: ${property}:${value} has no dark version in ${t.slice(0, 90)}`);
    assert.doesNotMatch(style.replace(/(?:^|;)[a-z-]*color:[^;]+/g, ""), /#|rgb/, `${e.template}: a colour set some other way in ${t.slice(0, 90)}`);
    if (/border-width/.test(style)) assert.ok(has.some(([, p]) => p === "border-color"), `${e.template}: a border with no colour of its own`);
    if (/^<(p|h1|h2|a|span)\b/.test(t) && !t.includes("aria-hidden")) assert.ok(has.some(([, p]) => p === "color"), `${e.template}: text with no colour of its own in ${t.slice(0, 90)}`);
  }
}

// Contrast of every text colour on what it sits on: 4.5 to 1 or more, light and dark.
function light(colour: string) {
  const parts = colour.startsWith("#") ? colour.slice(1).match(/../g)!.map((h) => parseInt(h, 16)) : colour.match(/\d+/g)!.map(Number);
  const [r, g, b] = parts.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
for (const [text, on] of [["ink", "card"], ["quiet", "card"], ["onsolid", "solid"]] as const)
  for (const theme of [1, 2] as const) {
    const [a, b] = [light(PAINT[text][theme]), light(PAINT[on][theme])].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${text} on ${on}: ${((a + 0.05) / (b + 0.05)).toFixed(2)} to 1`);
  }

// One minute and one day are singular, and the scale has as many steps as the number says.
const steps = (e: Email) => e.html.match(/<td class="scale/g)?.length ?? 0;
for (const [e, words, count] of [
  [codeEmail("sign-in", undefined, 1), "1 minute", 1],
  [codeEmail("sign-in", undefined, 5), "5 minutes", 5],
  [codeEmail("sign-in", undefined, 60), "60 minutes", 0],
  [invitation({ ...invite, days: 1 }), "1 day", 1],
  [mail, "7 days", 7],
] as const) {
  for (const part of [e.text, seen(e.html)]) assert.match(part, new RegExp(`(for|after) ${words}\\b`));
  assert.equal(steps(e), count, words);
}

// Hostile input: the markup is the same as for harmless input, tag for tag, so none of it became markup.
const EVIL = `"><img src=x onerror=alert(1)><a href='//statuswire.example'>&amp;</a><!--`;
const shape = (e: Email) => tags(e.html).map((t) => `${/^<\w+/.exec(t)![0]} ${(t.match(/ [a-z-]+(?==")/g) ?? []).join("")}`);
for (const why of ["sign-in", "confirm", "setup"] as const) {
  const e = codeEmail(why, EVIL);
  assert.deepEqual(shape(e), shape(codeEmail(why)), `host in ${why}`);
  assert.ok(!e.subject.includes("img") && e.html.includes(esc(EVIL).replaceAll("&#39;", "&rsquo;")));
}
for (const field of ["from", "role", "url"] as const) {
  const value = field === "from" ? `a${EVIL}@statuswire.example` : field === "url" ? LINK + EVIL : EVIL;
  const e = invitation({ ...invite, [field]: value });
  assert.deepEqual(shape(e), shape(mail), `${field} in an invitation`);
  assert.equal(e.subject, mail.subject, "nothing given to an invitation is in its subject");
}

console.log("email-templates: all checks passed");
