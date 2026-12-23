// Every email statuswire sends, in one place. Each template returns a subject, a plain-text body and an HTML body. The
// look they share is in email-parts.ts. To see them all: node --experimental-strip-types scripts/email-preview.ts
// A code email holds the code, how long it works and where to type it, and nothing a visitor typed. An invitation goes
// to someone who did not ask for it, so nothing its sender wrote goes in either: only their address, the role and the link.
import { address, button, facts, heading, lead, lifetime, page, plural, readout } from "./email-parts.ts";

export type Email = { template: string; subject: string; text: string; html: string };

// why: what the code is for, so an email asked for one thing never reads as another. host: the only site to type it on.
export type CodeFor = "sign-in" | "confirm" | "setup";
// The code is never in the subject, which mail servers and mail services keep in their logs.
const CODE: Record<CodeFor, { subject: string; title: string; use: string; lead?: string; stray: [title: string, body: string] }> = {
  "sign-in": {
    subject: "Your statuswire sign-in code",
    title: "Your sign-in code",
    use: "sign in to statuswire",
    stray: ["Didn't ask for this?", "Ignore this email. Nobody can sign in with your address without the code."],
  },
  confirm: {
    subject: "Your code to confirm a change on statuswire",
    title: "Your code to confirm it's you",
    use: "confirm a change on statuswire",
    lead: "Some changes need a second check, like deleting something or connecting Google or GitHub.",
    stray: ["Didn't ask for this?", "Someone else may be signed in as you. Don't share the code. In Settings, open Sign-in and devices and sign out all other devices."],
  },
  setup: {
    subject: "Your code to set up statuswire",
    title: "Your code to set up statuswire",
    use: "set up your new statuswire install",
    lead: "It makes you the first admin of this install.",
    stray: ["Didn't install statuswire?", "Ignore this email. Someone may have typed your address by mistake."],
  },
};

export function signInCode({ code, minutes, why, host }: { code: string; minutes: number; why: CodeFor; host: string }): Email {
  const c = CODE[why];
  const time = plural(minutes, "minute");
  const only: [string, string] = [`Type it only on ${host}`, "It works once. Nobody from statuswire will ask you for it."];
  return {
    template: `code-${why}`,
    subject: c.subject,
    text: `${c.title}:

${code}

It works once, for ${time}.${c.lead ? `\n${c.lead}` : ""}

${only[0]}.
Nobody from statuswire will ask you for it.

${c.stray[0]}
${c.stray[1]}
`,
    html: page({
      title: c.subject,
      preview: `${code} is your code to ${c.use}. It works once, for ${time}.`,
      main: heading(c.title) + (c.lead ? lead(c.lead) : "") + readout(code) + lifetime(minutes, "minute"),
      pair: [only, c.stray],
    }),
  };
}

// Someone's invitation, to an address that did not ask for it, so nothing its sender could write is in it: not their
// name and not the organization's, which can say anything. from is the sender's own address, which they have proven. The
// page the link opens shows the organization's name.
export function invitation({ url, from, role, days }: { url: string; from: string; role: string; days: number }): Email {
  const title = "You're invited to join an organization";
  const what = "statuswire shows if the services a team uses are working.";
  const safe: [string, string] = ["To join", "Sign in with this email address, then accept. Opening the link doesn't sign you in or join anything."];
  const stray: [string, string] = ["Don't know the sender?", "Ignore this email. Nothing happens unless you accept."];
  const time = plural(days, "day");
  return {
    template: "invitation",
    subject: "An invitation to join an organization on statuswire",
    text: `${from} invited you to join an organization on this statuswire install, as ${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}. The link shows which one.

See the invitation:
${url}

It works once, for ${time}.

${safe[0]}
${safe[1]}

${stray[0]}
${stray[1]}

${what}
`,
    html: page({
      title: "An invitation to join an organization on statuswire",
      preview: `From ${from}. The invitation works once, for ${time}.`,
      main: heading(title) + lead(`Open the invitation to see which one. ${what}`) + facts([["From", from], ["Your role", role]]) + button(url, "See the invitation") + lifetime(days, "day"),
      pair: [safe, stray],
      last: ["Button not working? Copy this address", address(url)],
    }),
  };
}
