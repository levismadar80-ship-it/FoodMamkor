// MEH-4350: the dark-mode colour maps of docs/DESIGN.md, as JSON.
//
// `design.md export` (the tool behind tailwind.tokens.json) has no dark mode
// as of @google/design.md 0.4.0, so it ignores the `colorsDark` and
// `colorsDarkInk` maps in DESIGN.md's front matter. This script reads those two
// maps and writes them to theme-dark.tokens.json, which theme-colors.js turns
// into CSS variables. It runs as part of `npm run design:export`;
// __tests__/ThemeColors.test.js runs it again and fails when the committed
// JSON no longer matches DESIGN.md.
//
// Usage: node scripts/export-dark-tokens.mjs [path/to/DESIGN.md]  (JSON on stdout)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HEX = /^#[0-9a-f]{6}$/i;

/** The `key: "#hex"` entries of one top-level front-matter map, in order. */
export function readMap(designMd, name) {
  // \r?: a Windows checkout (core.autocrlf) gives DESIGN.md CRLF line ends.
  const frontMatter = designMd.split(/^---\r?$/m)[1];
  if (!frontMatter) throw new Error("DESIGN.md has no front matter");
  const lines = frontMatter.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `${name}:`);
  if (start === -1)
    throw new Error(`DESIGN.md front matter has no ${name}: map`);
  const map = {};
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // next top-level key ends the map
    if (/^\s*(#.*)?$/.test(line)) continue; // blank or comment
    const entry = /^ {2}([\w-]+): "([^"]+)"$/.exec(line);
    if (!entry || !HEX.test(entry[2]))
      throw new Error(`${name}: cannot read «${line.trim()}»`);
    if (entry[1] in map)
      throw new Error(`${name}: ${entry[1]} is listed twice`);
    map[entry[1]] = entry[2].toLowerCase();
  }
  return map;
}

export function exportDarkTokens(designMd) {
  return {
    colorsDark: readMap(designMd, "colorsDark"),
    colorsDarkInk: readMap(designMd, "colorsDarkInk"),
  };
}

const here = path.dirname(fileURLToPath(import.meta.url));
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const file = process.argv[2] ?? path.join(here, "../../docs/DESIGN.md");
  process.stdout.write(
    `${JSON.stringify(exportDarkTokens(fs.readFileSync(file, "utf8")), null, 2)}\n`,
  );
}
