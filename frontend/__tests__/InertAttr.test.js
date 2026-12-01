/**
 * MEH-2253 — `inert` must be PRESENT on the parked StickyContactBar in the
 * React that actually renders the page, not only in the one vitest runs.
 *
 * Two real renderers, no copies: node_modules react (what vitest and every
 * component test use) and Next's vendored React (what the App Router builds
 * and serves with). Until MEH-1522 these were 18 and 19, and the pre-fix `""`
 * idiom was right in one and dropped in the other. Since MEH-1522 both are on
 * 19; the anchor row fails if they drift onto different majors again, and the
 * `""` control row now fails in BOTH runtimes, so vitest sees the MEH-2253 bug.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

import { inertAttrValueFor, INERT_PRESENT } from "@/lib/inert-attr";

const req = createRequire(import.meta.url);
const RT = req("react");
const DT = req("react-dom/server");
// The App Router alias target. Not a public API, but it IS the runtime the
// page ships with — a test that never touches it cannot see this bug.
//
// Deliberately NOT a try/catch → test.skip: the two R19 rows are the subject
// of this file, and a skip when the path moves would report green in the one
// world (a Next bump changing the shipped React) where the bug can come back
// — testing.md, "a guard that consults its own subject". A moved path fails
// by name instead of as an opaque MODULE_NOT_FOUND from module setup.
const reqVendored = (path) => {
  try {
    return req(path);
  } catch (error) {
    throw new Error(
      `InertAttr.test.js: Next's vendored React moved — "${path}" no longer resolves ` +
        `(${error && error.code ? error.code : error}). Point R19/D19 at the new App Router alias target; ` +
        "do not skip these rows.",
    );
  }
};
const R19 = reqVendored("next/dist/compiled/react");
const D19 = reqVendored("next/dist/compiled/react-dom/server");

const markup = (R, D, inert) =>
  D.renderToStaticMarkup(R.createElement("div", { inert }, "x"));

describe("inertAttrValueFor — picks the value each React serializes as present", () => {
  // MEH-1522: the tests must run the major the site ships. A Next bump that
  // moves the vendored React to 20 while node_modules stays on 19 reds this.
  it("anchors: the test runtime and the shipped runtime are on the same major (19+)", () => {
    const major = (R) => Number(R.version.split(".")[0]);
    expect(major(RT)).toBeGreaterThanOrEqual(19);
    expect(major(RT)).toBe(major(R19));
  });

  it("returns '' below 19 and true from 19 on; INERT_PRESENT follows the importing React", () => {
    expect(inertAttrValueFor("18.3.1")).toBe("");
    expect(inertAttrValueFor(R19.version)).toBe(true);
    expect(inertAttrValueFor(undefined)).toBe(""); // unknown → the pass-through idiom
    expect(INERT_PRESENT).toBe(inertAttrValueFor(RT.version)); // the React vitest imports
    expect(INERT_PRESENT).toBe(true);
  });

  it("test runtime: the helper's value renders inert; the OLD `\"\"` idiom is dropped (control)", () => {
    expect(markup(RT, DT, INERT_PRESENT)).toContain('inert=""');
    expect(markup(RT, DT, "")).not.toContain("inert");
  });

  it("Next's shipped React: the helper's value renders inert; the OLD `\"\"` idiom is dropped — the MEH-2253 bug", () => {
    expect(markup(R19, D19, inertAttrValueFor(R19.version))).toContain('inert=""');
    expect(markup(R19, D19, "")).not.toContain("inert");
  });

  it("both runtimes: undefined removes the attribute (the visible-bar branch)", () => {
    expect(markup(RT, DT, undefined)).not.toContain("inert");
    expect(markup(R19, D19, undefined)).not.toContain("inert");
  });
});
