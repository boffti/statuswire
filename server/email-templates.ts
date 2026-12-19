// Every email statuswire sends, in one place. Each template returns a subject, a plain-text body and an HTML body.
// Nothing a visitor typed goes into an email: only the link and the lifetime below.
export type Email = { template: string; subject: string; text: string; html: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

function layout(lines: string[], link: { url: string; label: string }) {
  const body = lines.map((l) => `<p style="margin:0 0 16px">${esc(l)}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f6f6f6;font-family:system-ui,-apple-system,sans-serif;color:#171717;font-size:15px;line-height:1.5">
<div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px">
<p style="margin:0 0 20px;font-weight:600;font-size:17px">statuswire</p>${body}
<p style="margin:24px 0"><a href="${esc(link.url)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px">${esc(link.label)}</a></p>
<p style="margin:0;color:#737373;font-size:13px">Or paste this address into your browser:<br>${esc(link.url)}</p>
</div></body></html>`;
}

export function signInLink({ url, minutes }: { url: string; minutes: number }): Email {
  const lines = [
    "Someone asked to sign in to statuswire with this email address.",
    `The link works once, for ${minutes} minutes. Opening it shows a page with a button; nothing happens until you press it.`,
    "If it was not you, ignore this email. Nobody can sign in without the link.",
  ];
  return {
    template: "sign-in-link",
    subject: "Your statuswire sign-in link",
    text: `${lines[0]}\n\nSign in: ${url}\n\n${lines[1]}\n\n${lines[2]}\n`,
    html: layout(lines, { url, label: "Sign in to statuswire" }),
  };
}
