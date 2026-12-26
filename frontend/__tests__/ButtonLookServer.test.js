/**
 * MEH-4467 — a file that can run on the server takes buttonLook from
 * ui/button-look, not from ui/Button. ui/Button is a client module, and calling
 * a function from it on the server fails `next build`; no unit test sees that,
 * because vitest has no server/client split.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

function offends(src) {
  if (/^["']use client["']/m.test(src)) return false;
  // one statement at a time: a single pattern over the whole file backtracks
  return src
    .split(";")
    .some((s) => s.includes("import ") && s.includes("buttonLook") && /\/ui(\/Button)?["']$/.test(s.trimEnd()));
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.jsx?$/.test(e.name)) out.push(full);
  }
  return out;
}

describe("buttonLook on the server", () => {
  it("catches a server file that imports it from the client module", () => {
    expect(offends('import Button, { buttonLook } from "@/components/ui/Button";')).toBe(true);
    expect(offends('"use client";\nimport { buttonLook } from "@/components/ui/Button";')).toBe(false);
    expect(offends('import { buttonLook } from "@/components/ui/button-look";')).toBe(false);
    expect(offends('import Button from "@/components/ui/Button";')).toBe(false);
  });

  it("no file without «use client» does", () => {
    const files = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "components"))];
    expect(files.length).toBeGreaterThan(300); // control: the walk found the code
    const bad = files.filter((f) => offends(fs.readFileSync(f, "utf8"))).map((f) => path.relative(ROOT, f));
    expect(bad).toEqual([]);
  });

  it("the shared file itself stays usable on the server", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/ui/button-look.js"), "utf8");
    expect(src).not.toMatch(/^["']use client["']/m);
    expect(src).not.toMatch(/^import /m);
  });
});
