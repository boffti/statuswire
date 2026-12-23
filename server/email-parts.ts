// The look every email shares: one lead tile with smaller tiles under it, like a corner of the wall. Square corners,
// hairlines and greys. On the wall colour means a service's state, and these emails report none, so the only colour is the
// green dot of the logo.
// How it stays readable in every inbox:
// - Tables and inline styles, small screen first. <style> only improves on that: some inboxes drop all of it.
// - Nothing is loaded and nothing is attached. The name is text because Amazon SES sends an inline picture as an
//   ordinary attachment, and a code email with an attachment looks like a trick.
// - Every colour goes through paint(), which also names the class that carries its dark version. Apple Mail uses those as
//   written. Gmail has no dark styles, so "light only" asks its apps to leave the light ones alone.
// - The only long number in a code email's source is the code, so nothing that looks for a code finds another. That is
//   why the ink is #17171a and not the wall's #171717, and why the dark page colour is written as rgb().

export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
// The same for our own sentences, with a curved apostrophe. It is a named entity because SES takes a body to be plain
// ASCII, and because the number of that character would be a second long number.
const say = (s: string) => esc(s).replaceAll("&#39;", "&rsquo;");

// Each colour, light and dark, and the CSS property it is for.
export const PAINT = {
  page: ["background-color", "#fafafa", "rgb(20,20,21)"],
  card: ["background-color", "#ffffff", "#19191b"],
  ink: ["color", "#17171a", "#ededed"],
  quiet: ["color", "#6b6b70", "#85858b"],
  line: ["border-color", "#e4e4e6", "#2c2c2f"],
  scale: ["border-color", "#b9b9bd", "#55555a"],
  start: ["border-left-color", "#17171a", "#ededed"],
  solid: ["background-color", "#17171a", "#ededed"],
  onsolid: ["color", "#ffffff", "#17171a"],
  dot: ["background-color", "#34c77b", "#34c77b"],
} as const;
type Paint = keyof typeof PAINT;
// The class and style attributes of one element: its colours by name, then the rest of its style.
const paint = (names: Paint[], css: string, cls = "") =>
  `class="${[...names, ...(cls ? [cls] : [])].join(" ")}" style="${css};${names.map((n) => `${PAINT[n][0]}:${PAINT[n][1]}`).join(";")}"`;

// Geist if the reader has it, then each system's own. It is never loaded: that would be a request to another server.
const FONT = "font-family:Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TABLE = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"`;
const BODY = `margin:0;${FONT};font-size:15px;line-height:22px`;

const STYLES = `<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%}
u + #body a{color:inherit;text-decoration:none}
#MessageViewBody a{color:inherit;text-decoration:none}
@media (min-width:360px){.code{font-size:72px !important;line-height:76px !important}}
@media (min-width:540px){
.outer{padding:48px 24px !important}
.pad{padding-left:28px !important;padding-right:28px !important}
.code{font-size:104px !important;line-height:104px !important}
.half{display:table-cell !important;width:50% !important}
.right{border-left-width:1px !important}
}
</style>
<style>a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;font:inherit !important}</style>
<style>
:root{color-scheme:light dark}
@media (prefers-color-scheme:dark){
${Object.entries(PAINT).map(([name, [property, , dark]]) => `.${name}{${property}:${dark} !important}`).join("\n")}
}
</style>
<!--[if mso]><style>*{font-family:'Segoe UI',Arial,sans-serif !important}.code{font-size:96px !important;line-height:100px !important}.dot{display:none !important}.right{border-left-width:1px !important}</style><![endif]-->`;

// The name, with the logo's green dot where the logo has it: beside the top of the letter, clear of it. It is an empty
// box with round corners, so it is never read aloud or copied. Classic Outlook would draw a square, so it gets none.
const NAME = `<p ${paint(["ink"], `margin:0;padding-bottom:36px;${FONT};font-size:18px;line-height:24px;font-weight:500;letter-spacing:-.01em`)}>statuswire<!--[if !mso]><!--><span aria-hidden="true" ${paint(["dot"], "display:inline-block;width:6px;height:6px;margin-left:3px;border-radius:50%;vertical-align:7px;font-size:0;line-height:0;mso-hide:all")}></span><!--<![endif]--></p>`;

// The words an inbox shows after the subject. The filler after them keeps the body's own text out of that line.
const preheader = (text: string) =>
  `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all">${esc(text)}${"&#847;&nbsp;".repeat(120)}</div>`;

export const heading = (text: string) => `<h1 ${paint(["ink"], `margin:0;${FONT};font-size:24px;line-height:30px;font-weight:600;letter-spacing:-.02em`)}>${say(text)}</h1>`;
export const lead = (text: string) => `<p ${paint(["quiet"], `${BODY};padding-top:8px`)}>${say(text)}</p>`;

// The code: one run of text, so copying it gives exactly its six digits. The space between them is letter-spacing.
export const readout = (code: string) =>
  `<p ${paint(["ink"], `margin:0;padding:32px 0 28px;${FONT};font-size:60px;line-height:64px;font-weight:600;letter-spacing:.01em;font-variant-numeric:tabular-nums;white-space:nowrap`, "code")}>${esc(code)}</p>`;

// How long something works, as a scale with one step for each minute or day. The words under it say the same, so a
// screen reader skips the drawing. More steps than fit on a phone are not drawn.
export function lifetime(count: number, unit: "minute" | "day") {
  const step = (i: number) =>
    `<td ${paint(i ? ["scale"] : ["scale", "start"], `height:11px;padding:0;font-size:0;line-height:0;border-style:solid;border-width:0 ${i === count - 1 ? 1 : 0}px 1px 1px`)}>&nbsp;</td>`;
  const scale = Number.isInteger(count) && count > 0 && count <= 31;
  const words = `${BODY};padding-top:8px;font-size:13px;line-height:18px`;
  return `${scale ? `<table ${TABLE} aria-hidden="true" style="table-layout:fixed;border-collapse:separate"><tr>${Array.from({ length: count }, (_, i) => step(i)).join("")}</tr></table>` : ""}
<table ${TABLE}><tr>
<td ${paint(["quiet"], words)}>Sent</td>
<td align="right" ${paint(["quiet"], words)}>Stops working after ${plural(count, unit)}</td>
</tr></table>`;
}
export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

// Names and values, as in the wall's side rail. An address too long for a phone breaks before its @, not inside a name.
export const facts = (rows: [name: string, value: string][]) =>
  `<table ${TABLE} style="margin-top:24px">${rows
    .map(([name, value]) => `<tr>
<td valign="top" ${paint(["line", "quiet"], `${BODY};padding:11px 16px 11px 0;border-style:solid;border-width:1px 0 0;white-space:nowrap`)}>${esc(name)}</td>
<td valign="top" align="right" ${paint(["line", "ink"], `${BODY};padding:11px 0;border-style:solid;border-width:1px 0 0;font-weight:500;word-break:break-word`)}>${esc(value).replace("@", "<wbr>@")}</td>
</tr>`)
    .join("")}</table>`;

// The colour is on the cell and the padding on the link, so it is a full button in Outlook too, and all of it presses.
export const button = (url: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 32px"><tr>
<td ${paint(["solid"], "mso-padding-alt:13px 22px")}><a href="${esc(url)}" ${paint(["onsolid"], `display:inline-block;padding:13px 22px;${FONT};font-size:15px;line-height:20px;font-weight:600;text-decoration:none`)}>${esc(label)}</a></td>
</tr></table>`;

// An address to copy when the button does not work. It is plain text, so what is read is what is copied.
export const address = (url: string) => `<span ${paint(["quiet"], "word-break:break-all")}>${esc(url)}</span>`;

const tile = (title: string, body: string, cls: string, attrs = "") =>
  `<td valign="top" ${attrs} ${paint(["line", "card"], `${attrs ? "display:block;width:auto;" : ""}padding:20px 20px 24px;border-style:solid;border-width:1px 0 0`, cls)}>
<h2 ${paint(["ink"], `${BODY};font-weight:600;word-break:break-word`)}>${say(title)}</h2>
<p ${paint(["quiet"], `${BODY};padding-top:4px;font-size:14px;line-height:21px`)}>${body}</p>
</td>`;
type TileText = [title: string, body: string];

// A whole email. main is HTML made by the parts above; pair is the two tiles under it, one under the other on a phone;
// last is one more, the full width, and its body is HTML too.
export function page({ title, preview, main, pair, last }: { title: string; preview: string; main: string; pair: [TileText, TileText]; last?: TileText }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${esc(title)}</title>
${STYLES}
</head>
<body id="body" ${paint(["page"], "margin:0;padding:0")}>
${preheader(preview)}
<table ${TABLE} ${paint(["page"], "margin:0")}><tr><td align="center" ${paint([], "padding:16px", "outer")}>
<!--[if mso]><table role="presentation" width="540" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table ${TABLE} ${paint(["line", "card"], "max-width:540px;border-style:solid;border-width:1px;border-collapse:separate;text-align:left")}>
<tr><td ${paint([], "padding:22px 20px 24px", "pad")}>
${NAME}
${main}
</td></tr>
<tr><td style="padding:0"><table ${TABLE} style="border-collapse:separate"><tr>
${tile(pair[0][0], say(pair[0][1]), "half pad", `width="50%"`)}
${tile(pair[1][0], say(pair[1][1]), "half right pad", `width="50%"`)}
</tr></table></td></tr>
${last ? `<tr>${tile(last[0], last[1], "pad")}</tr>` : ""}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
