// MEH-4605 (13/12): an element screenshot taken straight from a locator can be
// one pixel taller on one CI runner than on another (Playwright clips from
// floor(top) to ceil(bottom), and the top is a fraction of a pixel that
// depends on the live rows above). That size mismatch sent every open PR red
// on the same frame. e2e/visual/element-shot.ts snaps the element first; this
// guard keeps every element shot going through it. Full-page shots
// (`expect(page)`) have no top to round and stay as they are.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const VISUAL = path.join(__dirname, "..", "e2e", "visual");

/** Receivers of `.toHaveScreenshot(` that are not `page`. Linear: no regex. */
export function directElementShots(src) {
  const found = [];
  const needle = ").toHaveScreenshot(";
  let at = src.indexOf(needle);
  while (at !== -1) {
    const open = src.lastIndexOf("expect(", at);
    const receiver = open === -1 ? "" : src.slice(open + "expect(".length, at).trim();
    if (receiver !== "page") found.push(receiver);
    at = src.indexOf(needle, at + needle.length);
  }
  return found;
}

describe("visual element shots go through expectElementShot (MEH-4605)", () => {
  it("the detector finds a direct element shot and ignores a page shot", () => {
    expect(directElementShots('await expect(band).toHaveScreenshot("a.png", SHOT);')).toEqual(["band"]);
    expect(directElementShots('await expect(page).toHaveScreenshot("home.png", {});')).toEqual([]);
  });

  it("no visual spec takes an element shot straight from a locator", () => {
    const specs = readdirSync(VISUAL).filter((f) => f.endsWith(".spec.ts"));
    expect(specs.length).toBeGreaterThan(0);
    const bad = specs.flatMap((f) =>
      directElementShots(readFileSync(path.join(VISUAL, f), "utf8")).map((r) => `${f}: expect(${r})`),
    );
    expect(bad).toEqual([]);
  });
});
