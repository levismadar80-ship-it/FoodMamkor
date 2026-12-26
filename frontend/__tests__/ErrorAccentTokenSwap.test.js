/**
 * MEH-1687 batch B (colour swaps, ruling «⚖️ 03/11» §1) — public surfaces spell
 * error red and warning gold as tokens, not as palette shades / raw hex.
 *
 *   text-red-500 (#ef4444)  → text-error  (#b3261e, the semantic error token)
 *   #8B6914 (removed gold, 4.48:1 on cream, sub-AA) → text-accent (#896714)
 *
 * Scope = the audit's: frontend/{app,components,lib} minus /admin/ and
 * /dashboard/ (those carry e2e specs that assert the old class — a separate
 * surface, not swept here).
 *
 * PasswordStrength.jsx was the one exception until 24/12/2026, when its word
 * moved to danger-600 for contrast (MEH-4467), so there is none now.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = ["app", "components", "lib"]
  .flatMap((d) => walk(path.join(ROOT, d)))
  .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
  .filter((rel) => !/\/(admin|dashboard)\//.test(rel));

// ADR-038 renamed red-N to danger-N at identical values; `text-danger-500` is
// the same #ef4444, so it is still not the error token on a public surface.
const RED = /\btext-(?:red|danger)-500\b/g;
// A quoted literal only — the ProducerHeader comment that NAMES the old gold
// ("the pre-revision #8B6914 failed") is history, not a rendered colour.
const OLD_GOLD = /["'`]#8B6914["'`]/gi;

describe("MEH-1687 B — error/accent colours are tokens on public surfaces", () => {
  it("corpus control: the walk is non-empty and the regex sees what it must", () => {
    expect(files.length, "corpus control").toBeGreaterThan(200);
    const bright = ["danger", "red"].map((scale) => `text-${scale}-500`);
    expect(`"${bright[0]}"; "hover:${bright[1]}"; "text-danger-600"`.match(RED)).toEqual(bright);
  });

  it("no text-red-500 on a public surface", () => {
    const offenders = [];
    let errorToken = 0;
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      if (/\btext-error\b/.test(src)) errorToken += 1;
      src.split("\n").forEach((line, i) => {
        if (RED.test(line)) offenders.push(`${rel}:${i + 1}`);
        RED.lastIndex = 0;
      });
    }
    expect(errorToken, "control: text-error is in use somewhere").toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("no rendered #8B6914 literal", () => {
    const offenders = [];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      src.split("\n").forEach((line, i) => {
        if (OLD_GOLD.test(line)) offenders.push(`${rel}:${i + 1}`);
        OLD_GOLD.lastIndex = 0;
      });
    }
    expect(offenders).toEqual([]);
  });
});
