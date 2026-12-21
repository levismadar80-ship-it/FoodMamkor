/**
 * MEH-3816: one price form. A price is the number, a NO-BREAK SPACE (U+00A0),
 * then the sign: «28 ₪», never «28₪» and never «₪28». formatPrice writes it in
 * code; messages/he.json writes it in copy. Both are held here so the two
 * cannot drift apart again.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { formatPrice } from "@/lib/utils";

const NBSP = "\u00A0";
const SIGN = "₪";

/** Every string leaf of a JSON value, with its dotted key path. */
function walk(node, trail = [], out = []) {
  if (typeof node === "string") out.push([trail.join("."), node]);
  else if (Array.isArray(node)) node.forEach((v, i) => walk(v, [...trail, i], out));
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, [...trail, k], out);
  return out;
}

describe("formatPrice writes number + NBSP + sign", () => {
  it("a whole price", () => {
    expect(formatPrice(28)).toBe(`28${NBSP}${SIGN}`);
  });
  it("a price with grouping and decimals ends with NBSP + sign", () => {
    expect(formatPrice(1234.5).endsWith(`${NBSP}${SIGN}`)).toBe(true);
  });
});

describe("messages/he.json writes the same form", () => {
  const he = JSON.parse(fs.readFileSync(path.join(__dirname, "../messages/he.json"), "utf8"));
  const withSign = walk(he).filter(([, v]) => v.includes(SIGN));

  it("finds the strings that carry a sign (the walk is not empty)", () => {
    expect(withSign.length).toBeGreaterThan(50);
  });

  it("a sign after a digit or a «}» has a NBSP right before it, and nothing else", () => {
    // digit or «}», then no space or a plain one, then the sign (U+00A0 is not matched)
    const bad = withSign
      .filter(([, v]) => /[\d}][^\S\u00A0]*₪/.test(v))
      .map(([k]) => k);
    expect(bad, `sign not preceded by U+00A0:\n${bad.join("\n")}`).toEqual([]);
  });

  it("no sign sits directly before a digit or a «{» (the old «₪35» form)", () => {
    const bad = withSign.filter(([, v]) => /₪[\d{]/.test(v)).map(([k]) => k);
    expect(bad, `sign before the number:\n${bad.join("\n")}`).toEqual([]);
  });
});
