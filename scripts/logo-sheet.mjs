// Run: node scripts/logo-sheet.mjs [logos folder]   (default: ../statuswire-feeds/logos)
// Draws every vendor's logo from the feed service's repo into one picture, components/logo-sheet.webp, and writes the
// order they are in to lib/logo-sheet.json. The long lists (Catalog, Feed health, the landing page's grid) show logos
// from it, so they make one request instead of one per vendor: Cloudflare refuses an address that asks for hundreds of
// logos in a few seconds, cached or not, and those showed as letters.
// Run it again when the feed service collects new logos. Until then a new vendor's logo is asked for on its own.
// sharp comes with Next.js, so it is found from there and is not a dependency of its own.
import { readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parse } from "node:path";

const sharp = createRequire(realpathSync("node_modules/next/package.json"))("sharp");
const dir = process.argv[2] ?? "../statuswire-feeds/logos";
const CELL = 64; // drawn 32 pixels wide at most (the landing page): sharp up to a 2x screen
const cols = 32;

const files = readdirSync(dir).filter((f) => /\.(png|svg)$/.test(f)).sort();
const cells = await Promise.all(
  files.map(async (f, i) => ({
    input: await sharp(`${dir}/${f}`, { density: 300 }).resize(CELL, CELL, { fit: "contain", background: "#0000" }).png().toBuffer(),
    left: (i % cols) * CELL,
    top: Math.floor(i / cols) * CELL,
  })),
);
const rows = Math.ceil(files.length / cols);
const out = await sharp({ create: { width: cols * CELL, height: rows * CELL, channels: 4, background: "#0000" } })
  .composite(cells)
  .webp({ quality: 80, alphaQuality: 85, effort: 6 })
  .toFile("components/logo-sheet.webp");
writeFileSync("lib/logo-sheet.json", `${JSON.stringify({ cols, rows, ids: files.map((f) => parse(f).name) })}\n`);
console.log(`${files.length} logos, ${out.size} bytes`);
