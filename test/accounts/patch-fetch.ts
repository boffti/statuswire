// Test only. Sends the server's calls to Google, GitHub and Cloudflare's Turnstile check to the local stub
// (stub-oauth.ts) instead, and leaves every other call alone. Used by node-preload.ts (Node) and worker-test.ts (the Worker).
const ROUTES: [string, string][] = [
  ["https://oauth2.googleapis.com/token", "/google/token"],
  ["https://www.googleapis.com/oauth2/v3/certs", "/google/certs"],
  ["https://github.com/login/oauth/access_token", "/github/token"],
  ["https://api.github.com/user/emails", "/github/emails"],
  ["https://api.github.com/user", "/github/user"],
  ["https://challenges.cloudflare.com/turnstile/v0/siteverify", "/turnstile/siteverify"],
];

export function patchFetch(stub: string) {
  const real = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const hit = ROUTES.find(([from]) => url === from || url.startsWith(`${from}?`));
    if (!hit) return real(input, init);
    const to = stub + hit[1] + url.slice(hit[0].length);
    return real(input instanceof Request ? new Request(to, input) : to, init);
  }) as typeof fetch;
}
