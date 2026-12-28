/**
 * Module:   scripts/split-generated.mjs
 * Purpose:  Cut orval's one file of response schemas into one file per API
 *           operation, and leave lib/generated/api.zod.js as a list of
 *           re-exports, so every import stays as it is.
 * Touches:  lib/generated/ only (made at install, not in git).
 * Does NOT: change a schema. It moves each generated block as it is.
 * Related:  orval.config.js runs it after each generation.
 * History:  MEH-4467 (25/12/2026).
 *
 * WHY: the bundler drops an unused schema only when no page at all uses it. In
 * one file, a page that reads one schema downloads the ones every other page
 * uses: 35 KB gzip in the first load of /producers, of which it needs about 5.
 * With a file for each operation, each page gets its own.
 */
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../lib/generated");
const main = join(dir, "api.zod.js");
const parts = join(dir, "operations");

const source = readFileSync(main, "utf8");
if (source.includes('from "./operations/')) {
  console.log("split-generated: already split");
  process.exit(0);
}
// Each block starts with its operation's comment; the first two pieces are the
// file header and the import line.
const pieces = source.split(/^(?=\/\*\*)/m).filter(Boolean);
const header = pieces.shift() ?? "";
const importLine = header.match(/^import \* as zod from .*$/m)?.[0];
if (!importLine) throw new Error("split-generated: orval's file no longer starts with its zod import");

// Each file gets zod and nothing else, so a schema that uses another
// operation's schema would only fail once a page loads it. Stop here instead.
const owner = new Map();
for (const block of pieces) for (const [, name] of block.matchAll(/^export const (\w+)/gm)) owner.set(name, block);
for (const block of pieces) {
  // Comments and quoted texts may say another schema's name; only code counts.
  // One pass over both: a text may hold "/*", and a comment may hold a quote.
  const code = block.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
  for (const [name] of code.matchAll(/(?<![\w$]|(?<!\.\.)\.)[A-Za-z_$][\w$]*(?!\s*:)\b/g)) {
    if (owner.has(name) && owner.get(name) !== block) throw new Error(`split-generated: a schema uses ${name} of another operation`);
  }
}

mkdirSync(parts, { recursive: true });
const kept = new Set();
const lines = pieces.map((block) => {
  const names = [...block.matchAll(/^export const (\w+)/gm)].map((m) => m[1]);
  if (names.length === 0) throw new Error(`split-generated: a block with no export:\n${block.slice(0, 200)}`);
  const file = `${names[names.length - 1]}.js`;
  if ([...kept].some((name) => name.toLowerCase() === file.toLowerCase())) throw new Error(`split-generated: two blocks named ${file}`);
  kept.add(file);
  writeFileSync(join(parts, file), `${importLine}\n\n${block.trimEnd()}\n`);
  return `export { ${names.join(", ")} } from "./operations/${file}";`;
});
// A route that left the API must not leave its file behind.
for (const old of readdirSync(parts)) if (!kept.has(old)) unlinkSync(join(parts, old));
writeFileSync(main, `${header.replace(importLine, "").trimEnd()}\n${lines.join("\n")}\n`);
console.log(`split-generated: ${lines.length} operations`);
