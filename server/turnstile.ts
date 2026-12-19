// Cloudflare Turnstile, checked before a sign-in email is counted or sent. Only on when TURNSTILE_SITE_KEY and
// TURNSTILE_SECRET_KEY are set. Sends Cloudflare the secret and the token the widget made, nothing else (no IP).
import { errorFields, log } from "./log.ts";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function turnstilePassed(secret: string, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (!data.success) log("warn", "turnstile_failed", { codes: data["error-codes"] ?? [] });
    return data.success === true;
  } catch (e) {
    // Fails closed: no answer from Cloudflare means no email.
    log("error", "turnstile_unreachable", errorFields(e));
    return false;
  }
}
