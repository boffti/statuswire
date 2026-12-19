// Test only: a stand-in for Google and GitHub sign-in on localhost. The browser is sent to /google/authorize or
// /github/authorize (see the routes in accounts.test.ts); the server's token and profile calls arrive here through
// patch-fetch.ts. POST /control sets who the next sign-in is; GET /control says how often Google's signing keys were
// asked for. The Turnstile check passes the answer "pass" and nothing else; GET /turnstile/count says how often it was
// asked.
import { createServer, type Server } from "node:http";

export type Person = { id: string; email: string; verified: boolean; name: string };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function startStub(port: number): Promise<Server> {
  let next: Person = { id: "1", email: "stub@example.com", verified: true, name: "Stub Person" };
  let certsAsked = 0;
  let turnstileAsked = 0;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const json = (body: unknown) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && url.pathname === "/control") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      next = JSON.parse(raw);
      return json({ ok: true });
    }
    if (url.pathname === "/control") return json({ certsAsked });
    if (url.pathname === "/turnstile/count") return json({ turnstileAsked });
    if (url.pathname === "/turnstile/siteverify") {
      turnstileAsked++;
      let raw = "";
      for await (const chunk of req) raw += chunk;
      return json({ success: JSON.parse(raw).response === "pass" });
    }
    if (url.pathname === "/google/certs") {
      certsAsked++;
      return json({ keys: [] });
    }
    if (url.pathname.endsWith("/authorize")) {
      const back = new URL(url.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", "stub-code");
      back.searchParams.set("state", url.searchParams.get("state")!);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === "/google/token") {
      // Better Auth reads the profile out of the id token it gets straight from the token endpoint, without checking
      // a signature, so an unsigned token is enough here.
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: "https://accounts.google.com", aud: "test-google", sub: next.id, email: next.email, email_verified: next.verified, name: next.name, iat: now, exp: now + 3600 };
      return json({ access_token: "stub-access", id_token: `${b64({ alg: "none", typ: "JWT" })}.${b64(claims)}.`, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
    }
    if (url.pathname === "/github/token") return json({ access_token: "stub-access", token_type: "bearer", scope: "read:user,user:email" });
    if (url.pathname === "/github/user") return json({ id: Number(next.id), login: next.name.replace(/\s/g, ""), name: next.name, email: null });
    if (url.pathname === "/github/emails") return json([{ email: next.email, primary: true, verified: next.verified }]);
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(port, "localhost", () => resolve(server)));
}
