// The one Workers runtime module the Worker entry uses. Declared here so `tsc` needs no Workers type package.
declare module "cloudflare:workers" {
  export function waitUntil(promise: Promise<unknown>): void;
}
