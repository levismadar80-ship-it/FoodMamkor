#!/usr/bin/env node
// @ts-check
/**
 * real-session — move a mocked E2E spec from the fake "e2e-token" to a real
 * seeded demo session (MEH-4707).
 *
 * Module:   scripts/codemods/real-session.mjs
 * Purpose:  Rewrites `await page.addInitScript(() => localStorage.setItem("token",
 *           "e2e-token"))` (one line, or a block whose only other lines are
 *           other localStorage keys) to `await signInAs(page, "<role>")`, and
 *           adds the import of flows/_real-session. The role is read from the
 *           spec's own `**\/auth/me` stub on the next lines: `ADMIN` or
 *           `role: "admin"` → admin, `role: "consumer"` → consumer,
 *           `role: "producer"` → producer.
 * Does NOT: guess. A token line whose role it cannot read (no auth/me stub
 *           next to it, a role held in a variable, an `if (user)` guard) is
 *           left as it is and printed for a hand edit. It never touches a
 *           spec that only mentions the token in a comment.
 * Usage:    node scripts/codemods/real-session.mjs [--dry] <spec>…
 *           Prints «changed», «skipped: <why>» per site. Safe to run twice:
 *           a migrated file has no token line left.
 * Related:  frontend/e2e/flows/_real-session.ts (signInAs) ·
 *           scripts/checks/e2e-fake-token-fixture-guard.sh.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const files = args.filter((a) => a !== "--dry");
if (!files.length) {
  console.error("usage: real-session.mjs [--dry] <spec>…");
  process.exit(2);
}

const TOKEN_LINE = /localStorage\.setItem\(\s*["']token["']\s*,\s*["']e2e-token["']\s*\)/;
const ONE_LINE = /^(\s*)await page\.addInitScript\(\(\) => localStorage\.setItem\(\s*["']token["']\s*,\s*["']e2e-token["']\s*\)\);\s*$/;

/** @param {string[]} lines @param {number} from */
function roleAfter(lines, from) {
  for (let i = from; i < Math.min(lines.length, from + 12); i++) {
    const l = lines[i];
    if (!/auth\/me/.test(l)) continue;
    const window = lines.slice(i, i + 10).join("\n");
    if (/json\(r,\s*ADMIN\)/.test(window) || /role:\s*"admin"/.test(window)) return "admin";
    if (/role:\s*"consumer"/.test(window)) return "consumer";
    if (/role:\s*"producer"/.test(window)) return "producer";
    return null;
  }
  return null;
}

let failures = 0;
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const lines = src.split("\n");
  let changed = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!TOKEN_LINE.test(line) || /^\s*(\/\/|\*)/.test(line)) {
      out.push(line);
      continue;
    }
    const one = line.match(ONE_LINE);
    if (one) {
      const role = roleAfter(lines, i + 1);
      if (!role) {
        console.log(`${file}:${i + 1}: skipped: no role in an auth/me stub next to it`);
        failures++;
        out.push(line);
        continue;
      }
      out.push(`${one[1]}await signInAs(page, "${role}");`);
      changed++;
      continue;
    }
    // Block form: the token line inside `await page.addInitScript(() => {`.
    // Only when the token line is the block's FIRST line: lines above it
    // would be left outside the block after the rewrite.
    const open = out.length - 1;
    const opener = out[open] ?? "";
    const blockOpen = opener.match(/^(\s*)await page\.addInitScript\(\(\) => \{\s*$/);
    if (!blockOpen) {
      console.log(`${file}:${i + 1}: skipped: token set in a form this codemod does not read (or not the first line of its init script)`);
      failures++;
      out.push(line);
      continue;
    }
    let end = i + 1;
    while (end < lines.length && !/^\s*\}\);\s*$/.test(lines[end])) end++;
    const role = roleAfter(lines, end + 1);
    if (!role) {
      console.log(`${file}:${i + 1}: skipped: no role in an auth/me stub next to it`);
      failures++;
      out.push(line);
      continue;
    }
    const rest = lines.slice(i + 1, end).filter((l) => l.trim() !== "");
    out[open] = `${blockOpen[1]}await signInAs(page, "${role}");`;
    if (rest.length) {
      out.push(`${blockOpen[1]}await page.addInitScript(() => {`);
      out.push(...lines.slice(i + 1, end + 1));
    }
    i = end;
    changed++;
  }
  if (!changed) {
    console.log(`${file}: unchanged`);
    continue;
  }
  let text = out.join("\n");
  if (!/from "\.{1,2}\/(\.\.\/)?_real-session"/.test(text)) {
    const rel = path.relative(path.dirname(file), "frontend/e2e/flows/_real-session").replace(/\\/g, "/");
    const spec = rel.startsWith(".") ? rel : `./${rel}`;
    const importLine = `import { signInAs } from "${spec}";`;
    const at = text.search(/^import .*_cloudinary-stub";$/m);
    if (at < 0) {
      console.log(`${file}: changed ${changed}, but no _cloudinary-stub import to anchor on: add «${importLine}» by hand`);
      failures++;
    } else {
      const eol = text.indexOf("\n", at);
      text = `${text.slice(0, eol + 1)}${importLine}\n${text.slice(eol + 1)}`;
    }
  }
  if (!dry) writeFileSync(file, text);
  console.log(`${file}: changed ${changed}${dry ? " (dry)" : ""}`);
}
process.exit(failures ? 1 : 0);
