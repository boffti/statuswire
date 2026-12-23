// Every email statuswire sends, in one place. Each template returns a subject, a plain-text body and an HTML body.
// Nothing a visitor typed goes into a sign-in email: only the link and the lifetime. An invitation goes to someone who
// did not ask for it, so nothing its sender wrote goes in either: only their address, the role and the link.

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

// Someone's invitation, to an address that did not ask for it, so nothing its sender could write is in it: not their
// name and not the organization's, which can say anything. from is the sender's own address, which they have proven. The
// page the link opens shows the organization's name.
export function invitation({ url, from, role, days }: { url: string; from: string; role: string; days: number }): Email {
  const lines = [
    `${from} invited you to join an organization on this statuswire install, as ${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}. The link shows which one.`,
    `To join, sign in with this email address. The invitation works once, for ${days} days. Opening the link does not sign you in or join anything.`,
    "If you do not know the sender, ignore this email. Nothing happens unless you accept.",
  ];
  return {
    template: "invitation",
    subject: "An invitation to join an organization on statuswire",
    text: `${lines[0]}\n\nSee the invitation: ${url}\n\n${lines[1]}\n\n${lines[2]}\n`,
    html: layout(lines, { url, label: "See the invitation" }),
  };
}
