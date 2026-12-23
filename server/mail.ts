// The mail sender, chosen by MAIL: "console" prints each email to the log (local development), "smtp" sends through your
// own mail server (Node only), "ses" sends through Amazon SES's v2 API (what an install on Cloudflare uses, since a
// Worker cannot open SMTP connections), at https://email.us-east-1.amazonaws.com for SES_REGION=us-east-1 (the hosted
// wall uses us-east-2: https://email.us-east-2.amazonaws.com). One call per email, SES v2 SendEmail with simple content:
// no configuration set and no template, so a key allowed only ses:SendEmail from the sending identity is enough.
// Templates are in email-templates.ts.
import { AwsClient } from "aws4fetch";
import type { Config } from "./config.ts";
import type { Email } from "./email-templates.ts";
import { log } from "./log.ts";

export type Send = (to: string, email: Email) => Promise<void>;
// SMTP needs raw TCP, so only the Node entry provides it; the Worker never bundles it.
export type SmtpFactory = (cfg: { from: string; url: string }) => Promise<Send>;

export async function makeSender(mail: Config["mail"], smtp?: SmtpFactory): Promise<Send> {
  if (mail.kind === "console")
    // For local development only: the text is printed in full, so its code or link can be used from the terminal.
    return async (to, email) => log("info", "mail_console", { to, subject: email.subject, text: email.text });
  if (mail.kind === "smtp") {
    if (!smtp) throw new Error("MAIL=smtp needs the Node server (Docker); a Cloudflare Worker cannot open SMTP connections");
    return smtp(mail);
  }
  const aws = new AwsClient({ accessKeyId: mail.accessKeyId, secretAccessKey: mail.secretAccessKey, service: "ses", region: mail.region, retries: 2 });
  const endpoint = `https://email.${mail.region}.amazonaws.com/v2/email/outbound-emails`;
  return async (to, email) => {
    const res = await aws.fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        FromEmailAddress: mail.from,
        Destination: { ToAddresses: [to] },
        Content: { Simple: { Subject: { Data: email.subject }, Body: { Text: { Data: email.text }, Html: { Data: email.html } } } },
      }),
    });
    // Only the status: SES's answer can name the address the email was for.
    if (!res.ok) throw Object.assign(new Error("SES refused the email"), { name: "SesError", code: `SES_${res.status}` });
  };
}
