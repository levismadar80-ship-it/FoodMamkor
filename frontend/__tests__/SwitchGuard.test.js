/**
 * MEH-3065 — every on/off switch on the site draws its track from
 * components/ui/Switch.jsx (<Switch> or <SwitchTrack>), never by hand.
 *
 * Two checks, each naming the file it fails on:
 *  1. A file that writes role="switch" must import from "@/components/ui/Switch"
 *     — a row that is itself the switch button keeps its own <button> and puts
 *     <SwitchTrack> inside it. The one exception is components/FilterOption.jsx:
 *     a filter is a choice, drawn as a button (check 3).
 *  2. No file outside ui/Switch.jsx draws the knob: a round `bg-surface shadow`
 *     span next to start-1/end-1 or translate-x — the signature of a
 *     hand-written track (13 of them before 13/11; the three in
 *     /admin/settings slid the knob with a physical transform, the wrong way
 *     in Hebrew).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app", "components"];
const OWNER = "components/ui/Switch.jsx";
const FILTER_OPTION = "components/FilterOption.jsx";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      walk(p, out);
    } else if (/\.(jsx?|tsx?)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

const files = DIRS.flatMap((d) => walk(path.join(ROOT, d))).map((p) => ({
  rel: path.relative(ROOT, p).split(path.sep).join("/"),
  src: fs.readFileSync(p, "utf8"),
}));

const KNOB = /(?:w-4 h-4|h-5 w-5) rounded-full bg-surface shadow(?:-sm)?[^`]{0,120}(?:start-1|end-1|translate-x)/;

describe("SwitchGuard (MEH-3065)", () => {
  it("scans a real corpus (control)", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((f) => f.rel === OWNER)).toBe(true);
    // the owner itself must match the knob signature, or check 2 is blind
    expect(KNOB.test(files.find((f) => f.rel === OWNER).src)).toBe(true);
  });

  it("every file with role=\"switch\" uses ui/Switch", () => {
    const offenders = files
      .filter((f) => f.rel !== OWNER)
      .filter((f) => f.rel !== FILTER_OPTION && /role="switch"/.test(f.src))
      .filter((f) => !/from ["']@\/components\/ui\/Switch["']/.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("no hand-drawn switch knob outside ui/Switch.jsx", () => {
    const offenders = files
      .filter((f) => f.rel !== OWNER)
      .filter((f) => KNOB.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  // 3. Sapir 22/12: in the «סינון» panel an off switch (a dark track, for
  //    contrast) read as on, beside pills that read right. A filter panel
  //    draws no switch: a file named *Filter* may not import ui/Switch.
  it("no filter panel uses a switch", () => {
    const panels = files.filter((f) => /Filter[A-Za-z]*\.jsx$/.test(f.rel));
    expect(panels.map((f) => f.rel)).toEqual(expect.arrayContaining([FILTER_OPTION, "components/FilterSheet.jsx", "components/rescue/RescueFilterSheet.jsx"]));
    expect(panels.filter((f) => /components\/ui\/Switch["']/.test(f.src)).map((f) => f.rel)).toEqual([]);
  });

  it("the track moves by logical inset, never translate-x", () => {
    const owner = files.find((f) => f.rel === OWNER).src;
    expect(owner).toMatch(/on \? "end-1" : "start-1"/);
    expect(owner).not.toMatch(/translate-x/);
  });
});
