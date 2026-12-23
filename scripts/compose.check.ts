// Run: node --experimental-strip-types --no-warnings scripts/compose.check.ts
// The install file people download from the landing page is the one in this repo, and its settings file is safe to copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(f, "utf8");
const compose = read("compose.yaml");
assert.equal(read("site/public/compose.yaml"), compose, "site/public/compose.yaml differs from compose.yaml: cp compose.yaml site/public/compose.yaml");
assert.ok(!/^\s*build:/m.test(compose), "compose.yaml must need nothing but Docker; building from source is compose.build.yaml");
assert.equal(compose.match(/^\s*ports:.*$/gm)?.join().trim(), 'ports: ["127.0.0.1:${WALL_PORT:-3080}:3000"]'); // one port, this machine only

const used = new Set([...compose.matchAll(/\$\{([A-Z_]+)/g)].map((m) => m[1]));
const guide = read("docs/self-host.md");
const example = new Set<string>();
for (const line of read(".env.example").split("\n")) {
  const set = /^#?([A-Z_]+)=(.*)$/.exec(line);
  if (!set) assert.ok(line === "" || line.startsWith("# "), `.env.example: ${line}`);
  // `ALERTS_KEY=   # a comment` reaches the container as the comment.
  else assert.ok(!/[\s#]/.test(set[2]) && example.add(set[1]), `.env.example: keep comments on their own line: ${line}`);
}
assert.deepEqual([...example].sort(), [...used].sort(), ".env.example and compose.yaml name different settings");
for (const name of used) assert.ok(guide.includes(`\`${name}\``), `docs/self-host.md does not explain ${name}`);
for (const [, block] of guide.matchAll(/```bash\n([\s\S]*?)```/g)) assert.ok(!/^[A-Z_]+=.*\s#/m.test(block), `docs/self-host.md: a comment after a setting: ${block}`);

// A comment after a command is part of the command when it is pasted into zsh.
for (const file of ["docs/self-host.md", "docs/self-host-accounts.md"])
  for (const [, block] of read(file).matchAll(/```(?:ba)?sh\n([\s\S]*?)```/g)) assert.ok(!/\S\s+#/.test(block), `${file}: put this comment on a line of its own, outside the block: ${block}`);

// The landing page's two install tabs give the guide's own commands.
const site = read("site/components/commands.tsx");
for (const [name, start] of [["COMPOSE", "# Run statuswire yourself"], ["DOCKER", "## The wall alone"]]) {
  const steps = new RegExp(`const ${name} = (\\[[\\s\\S]*?\\n\\]) as const;`).exec(site)![1].replace(/,\n\]$/, "\n]");
  const commands = (JSON.parse(steps) as string[][]).flatMap(([, ...c]) => c).join("\n");
  assert.equal(commands, /```bash\n([\s\S]*?)\n```/.exec(guide.slice(guide.indexOf(start)))![1], `site/components/commands.tsx ${name} differs from docs/self-host.md "${start}"`);
}
console.log("compose: all checks passed");
