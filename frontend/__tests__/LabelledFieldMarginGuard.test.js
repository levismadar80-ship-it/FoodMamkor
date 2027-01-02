/**
 * MEH-4821 — a margin in the className of a labelled field lands on the
 * control and not on the block round it, so the label sticks to the text above
 * and parts from its own field (the billing windows, 31/12/2026). The gap goes
 * on a box round the field, or on the parent's space-y.
 */
import { describe, it, expect } from "vitest";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const FIELD = /<(Input|EmailField|PhoneField|Textarea|Select|DateField|PasswordField)\b/g;

/** The opening tag that starts at `from`: up to the first «>» outside braces. */
function openingTag(src, from) {
  let depth = 0;
  for (let i = from; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") depth -= 1;
    else if (src[i] === ">" && depth === 0) return src.slice(from, i);
  }
  return "";
}

const hits = (src) =>
  [...src.matchAll(FIELD)]
    .map((m) => openingTag(src, m.index))
    .filter((tag) => /\slabel=/.test(tag) && !/\sinline\b/.test(tag))
    .filter((tag) => (/className="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s/).some((c) => /^-?m[tby]-/.test(c)));

describe("a labelled field takes no vertical margin (MEH-4821)", () => {
  it("catches the shape that was on the site (self-test)", () => {
    expect(hits('<Textarea className="mt-4 resize-none" label={t("a")} />')).toHaveLength(1);
    expect(hits('<Textarea className="resize-none" label={t("a")} />')).toHaveLength(0);
    expect(hits('<Input inline className="mt-2 w-full" aria-label="a" />')).toHaveLength(0);
  });

  it("none in app/ and components/", () => {
    const files = execSync('git ls-files "app/*.js" "app/*.jsx" "components/*.jsx"', { cwd: ROOT, encoding: "utf8" })
      .split("\n").map((f) => f.replace(/^"|"$/g, "")).filter(Boolean);
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((f) => hits(fs.readFileSync(path.join(ROOT, f), "utf8")).length)).toEqual([]);
  });
});
