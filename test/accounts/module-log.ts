// Test only: writes the address of every module Node loads to MODULE_LOG, so modes.test.ts can show what Open mode
// never loads.
import { appendFileSync } from "node:fs";
import * as nodeModule from "node:module";

// registerHooks is in Node 24; the installed @types/node does not know it yet.
type Resolve = (specifier: string, context: object, next: (s: string, c: object) => { url: string }) => { url: string };
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: Resolve }) => void };

const file = process.env.MODULE_LOG;
if (file)
  registerHooks({
    resolve(specifier, context, next) {
      const r = next(specifier, context);
      appendFileSync(file, `${r.url}\n`);
      return r;
    },
  });
