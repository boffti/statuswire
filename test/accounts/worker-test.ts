// Test only: the Worker with its Google and GitHub calls sent to the stub provider, and the client address taken from
// x-test-ip, so each test can act as its own visitor (wrangler dev would give every request the same address).
// The flood limit counts only requests that send x-test-flood: the other tests make many from one address.
import worker from "../../server/worker.ts";
import { patchFetch } from "./patch-fetch.ts";

let patched = false;

const testWorker = {
  fetch(req: Request, all: Parameters<typeof worker.fetch>[1] & { STUB_URL?: string }) {
    const env = req.headers.has("x-test-flood") ? all : ({ ...all, API_LIMIT: undefined } as unknown as typeof all);
    if (!patched && env.STUB_URL) patchFetch(env.STUB_URL);
    patched = true;
    const ip = req.headers.get("x-test-ip");
    if (!ip) return worker.fetch(req, env);
    const headers = new Headers(req.headers);
    headers.set("cf-connecting-ip", ip);
    return worker.fetch(new Request(req, { headers }), env);
  },
};

export default testWorker;
