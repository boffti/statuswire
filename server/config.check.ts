// Run: node --experimental-strip-types --no-warnings server/config.check.ts
// A weak BETTER_AUTH_SECRET stops the server: missing, short, public, or plainly not random.
import assert from "node:assert/strict";
import { ConfigError, readConfig } from "./config.ts";

const env = (secret: string | undefined) => ({ MODE: "accounts", BASE_URL: "http://localhost:3000", BETTER_AUTH_SECRET: secret });
const refused = (secret: string | undefined) => {
  try {
    readConfig(env(secret));
  } catch (e) {
    assert.ok(e instanceof ConfigError);
    return /BETTER_AUTH_SECRET/.test(e.message);
  }
  return false;
};

for (const [why, secret] of [
  ["missing", undefined],
  ["empty", ""],
  ["32 spaces", " ".repeat(32)],
  ["short", "too-short"],
  ["short once trimmed", `  ${"k9Qz".repeat(7)}  `],
  ["Better Auth's fallback", "better-auth-secret-12345678901234567890"],
  ["this repo's old test secret", "test-secret-0123456789abcdef0123456789abcdef"],
  ["the old test secret with spaces round it", " test-secret-0123456789abcdef0123456789abcdef\n"],
  ["one character 32 times", "a".repeat(32)],
  ["changeme four times", "changeme".repeat(4)],
  ["one part repeated", "Kx7#pQ2!wZ9&".repeat(3)],
  ["seven different characters", "abcdefg".repeat(5)],
] as const)
  assert.ok(refused(secret), `${why} should be refused`);

// Random secrets pass: what `openssl rand -base64 32` and `openssl rand -hex 16` make, trimmed of a trailing newline.
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
for (let i = 0; i < 200; i++) {
  assert.equal(readConfig(env(`${btoa(String.fromCharCode(...random(32)))}\n`)).secret.length, 44);
  readConfig(env(Array.from(random(16), (b) => b.toString(16).padStart(2, "0")).join("")));
}

console.log("config: all checks passed");
