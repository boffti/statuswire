// Test only: `node --import ./test/accounts/node-preload.ts server/node.ts`.
import { patchFetch } from "./patch-fetch.ts";

if (process.env.STUB_URL) patchFetch(process.env.STUB_URL);
