// Plain SMTP for self-hosters, through nodemailer. Node only: imported by server/node.ts, never by the Worker.
import type { SmtpFactory } from "./mail.ts";

export const smtp: SmtpFactory = async ({ from, url }) => {
  const { createTransport } = await import("nodemailer");
  const transport = createTransport(url);
  return async (to, email) => {
    await transport.sendMail({ from, to, subject: email.subject, text: email.text, html: email.html });
  };
};
