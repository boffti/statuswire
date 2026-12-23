// The accounts server's settings, read once from the environment (process.env in Node, the Worker's vars and secrets on
// Cloudflare). Every setting is listed in docs/self-host-accounts.md. A setting that would leave the install unsafe stops
// it: Node refuses to start, and a Worker answers every /api request with an error until it is fixed.
import { LIMITS } from "./limits.ts";

export type Mode = "open" | "owner" | "accounts";
export type Env = Record<string, string | undefined>;

export type Config = {
  mode: Exclude<Mode, "open">;
  baseURL: string;
  origin: string;
  secret: string;
  signUp: "open" | "closed";
  mail:
    | { kind: "console" }
    | { kind: "smtp"; from: string; url: string }
    | { kind: "ses"; from: string; region: string; accessKeyId: string; secretAccessKey: string };
  google?: { clientId: string; clientSecret: string };
  github?: { clientId: string; clientSecret: string };
  turnstile?: { siteKey: string; secretKey: string };
  emailsPerDay: number;
  emailCeiling: number;
};

export class ConfigError extends Error {}

// Secrets that are public: Better Auth's built-in fallback (in its source), and the one this repo's tests used to
// have. A cookie signed with either can be forged by anyone.
const KNOWN_SECRETS = ["better-auth-secret-12345678901234567890", "test-secret-0123456789abcdef0123456789abcdef"];

export function readMode(env: Env): Mode {
  const mode = env.MODE || "open";
  if (mode !== "open" && mode !== "owner" && mode !== "accounts") throw new ConfigError(`MODE must be open, owner or accounts, not "${mode}"`);
  return mode;
}

export function readConfig(env: Env): Config {
  const mode = readMode(env);
  if (mode === "open") throw new ConfigError("Open mode has no accounts settings");
  const problems: string[] = [];
  const need = (key: string) => {
    const v = env[key]?.trim();
    if (!v) problems.push(`${key} is not set`);
    return v ?? "";
  };

  const secret = env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (!secret) problems.push("BETTER_AUTH_SECRET is not set. Make one with: openssl rand -base64 32");
  else if (secret.length < 32) problems.push("BETTER_AUTH_SECRET is shorter than 32 characters");
  else if (KNOWN_SECRETS.includes(secret)) problems.push("BETTER_AUTH_SECRET is a published default value");
  // A made-up value rather than a random one. 32 random characters, even hex digits only, have far more than 7
  // different characters (fewer happens about once in 28 million tries), and are not one short part repeated.
  else if (new Set(secret).size < 8 || /^([\s\S]+?)\1+$/.test(secret))
    problems.push("BETTER_AUTH_SECRET is not random: too few different characters, or one part repeated. Make one with: openssl rand -base64 32");

  let baseURL = need("BASE_URL").replace(/\/+$/, "");
  let origin = "";
  let local = false;
  try {
    const u = new URL(baseURL);
    local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) problems.push("BASE_URL must start with https:// (http:// only for localhost)");
    if (u.pathname !== "/" || u.search || u.hash) problems.push("BASE_URL must be an origin only, like https://statuswire.example");
    origin = u.origin;
    baseURL = u.origin;
  } catch {
    if (baseURL) problems.push("BASE_URL is not a valid address");
  }

  const signUp = env.SIGNUP || "closed";
  if (signUp !== "open" && signUp !== "closed") problems.push("SIGNUP must be open or closed");
  if (mode === "owner" && signUp === "open") problems.push("Owner mode has no sign-up: remove SIGNUP=open, or use MODE=accounts");

  let mail: Config["mail"] = { kind: "console" };
  const kind = env.MAIL || "console";
  if (kind === "smtp") mail = { kind, from: need("MAIL_FROM"), url: need("SMTP_URL") };
  else if (kind === "ses")
    mail = { kind, from: need("MAIL_FROM"), region: need("SES_REGION"), accessKeyId: need("SES_ACCESS_KEY_ID"), secretAccessKey: need("SES_SECRET_ACCESS_KEY") };
  else if (kind !== "console") problems.push("MAIL must be console, smtp or ses");
  // The console sender prints sign-in codes to the log, where anyone who can read the log could sign in as anyone.
  if (kind === "console" && baseURL && !local) problems.push("MAIL=console prints sign-in codes to the log, so it works only on localhost. Set MAIL=smtp or MAIL=ses");

  const pair = (id: string, secretKey: string) => {
    const a = env[id]?.trim();
    const b = env[secretKey]?.trim();
    if (!a && !b) return undefined;
    if (!a || !b) {
      problems.push(`${id} and ${secretKey} must be set together`);
      return undefined;
    }
    return [a, b] as const;
  };
  const g = pair("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  const gh = pair("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET");
  const ts = pair("TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY");

  const budget = env.EMAIL_DAILY_BUDGET ? Number(env.EMAIL_DAILY_BUDGET) : LIMITS.emailsPerDay.max;
  if (!Number.isInteger(budget) || budget < 1) problems.push("EMAIL_DAILY_BUDGET must be a whole number above 0");
  const ceiling = env.EMAIL_DAILY_CEILING ? Number(env.EMAIL_DAILY_CEILING) : budget * LIMITS.emailCeilingTimesBudget;
  if (!Number.isInteger(ceiling) || ceiling < budget) problems.push("EMAIL_DAILY_CEILING must be a whole number, at least EMAIL_DAILY_BUDGET");

  if (problems.length) throw new ConfigError(`The accounts server cannot start:\n- ${problems.join("\n- ")}`);
  return {
    mode,
    baseURL,
    origin,
    secret,
    signUp: signUp as Config["signUp"],
    mail,
    google: g && { clientId: g[0], clientSecret: g[1] },
    github: gh && { clientId: gh[0], clientSecret: gh[1] },
    turnstile: ts && { siteKey: ts[0], secretKey: ts[1] },
    emailsPerDay: budget,
    emailCeiling: ceiling,
  };
}
