import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// A session looks in .claude/rules/scripts.md before a recurring step. On 24/12
// eight codemods had no row there, so the next sweep did not know they existed.
const ROOT = path.resolve(__dirname, "../..");
const missing = (names, table) => names.filter((n) => !table.includes(n));

describe("scripts.md names every codemod and QA script", () => {
  it("no script is missing from the table", () => {
    const table = fs.readFileSync(path.join(ROOT, ".claude/rules/scripts.md"), "utf8");
    const names = ["scripts/codemods", "scripts/qa"].flatMap((d) =>
      fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.(mjs|py|sh)$/.test(f) && !/\.test\./.test(f)),
    );
    expect(names).toContain("button.mjs");
    expect(missing(names, table)).toEqual([]);
  });
  it("reports a script without a row", () => {
    expect(missing(["card.mjs", "new.mjs"], "| `card.mjs` |")).toEqual(["new.mjs"]);
  });
});
