// @ts-check
// Module:   ThirdPartyLicenses.test
// Purpose:  public/third-party-licenses.txt names every direct dependency a
//           browser gets, so a new library does not ship without its licence.
// Does NOT: compare versions (a version bump would turn every update PR red) or
//           notice a new library that comes in only through another one.
// Related:  scripts/third-party-licenses.mjs (writes the file).
// History:  MEH-4467 (creation).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NOT_IN_BROWSER, OUT } from "../scripts/third-party-licenses.mjs";
import pkg from "../package.json";

const file = readFileSync(OUT, "utf8");
const shipped = Object.keys(pkg.dependencies).filter((name) => !NOT_IN_BROWSER.has(name));

describe("the published licence texts", () => {
  it.each(shipped)("%s is in the file (else run node scripts/third-party-licenses.mjs)", (name) => {
    expect(file).toContain(`\n${name}@`);
  });

  it("carries react-leaflet's full licence, which asks for it", () => {
    expect(file).toContain("Hippocratic License");
  });
});
