#!/usr/bin/env node
/**
 * Module:   price-nbsp
 * Purpose:  One price form in the Hebrew copy: the amount, a no-break space,
 *           then ₪ («28 ₪»), the CLDR he-IL form Intl.NumberFormat prints.
 *           Rewrites «{x}₪», «{x} ₪», «28₪», «₪{x}» and «₪28» in the given
 *           message files. Safe to run twice: a second run changes nothing.
 * Does NOT: touch formatPrice (frontend/lib/utils.js) or tests; touch en.json
 *           unless named (English puts the sign first).
 * History:  MEH-3816 design sweep (21/12/2026): «28₪» and «28 ₪» on one screen.
 * Usage:    node scripts/codemods/price-nbsp.mjs [--dry] frontend/messages/he.json
 */
import { readFileSync, writeFileSync } from "node:fs";

const NBSP = "\u00A0";
const AMOUNT = String.raw`(\{[A-Za-z_][\w, #{}]*?\}|\d[\d,.]*)`;
const RULES = [
  // amount then sign, no space or an ordinary space
  [new RegExp(`${AMOUNT}[ ]?₪`, "g"), `$1${NBSP}₪`],
  // sign then amount («₪{price}», «₪32»)
  [new RegExp(`₪[ ]?${AMOUNT}`, "g"), `$1${NBSP}₪`],
];

const args = process.argv.slice(2);
const dry = args.includes("--dry");
for (const file of args.filter((a) => a !== "--dry")) {
  const before = readFileSync(file, "utf8");
  let after = before;
  let n = 0;
  for (const [re, to] of RULES) {
    after = after.replace(re, (...m) => {
      const out = to.replace("$1", m[1]);
      if (out !== m[0]) n += 1;
      return out;
    });
  }
  if (n === 0) {
    console.log(`${file}: already done`);
    continue;
  }
  JSON.parse(after); // still valid JSON, or throw before writing
  if (!dry) writeFileSync(file, after);
  console.log(`${file}: ${n} price(s) ${dry ? "would change" : "changed"}`);
}
