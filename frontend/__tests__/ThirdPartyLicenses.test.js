// @ts-check
// Module:   ThirdPartyLicenses.test
// Purpose:  A library whose licence nobody has read does not ship. The page
//           itself, public/third-party-licenses.txt, is made at every install.
// Does NOT: read the licence text, or look at libraries that stay on the server
//           (docs/audits/dependency-licenses.md).
// Related:  scripts/third-party-licenses.mjs, scripts/postinstall.mjs.
// History:  MEH-4467 (creation; 26/12/2026 the page became generated).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NOT_IN_BROWSER, OUT, collect } from "../scripts/third-party-licenses.mjs";
import pkg from "../package.json";

const sentryBrowser = JSON.parse(readFileSync(path.resolve(__dirname, "../node_modules/@sentry/browser/package.json"), "utf8"));

/** Read in docs/audits/dependency-licenses.md: commercial use is allowed and
 * none asks us to publish our code. */
const READ = new Set(["MIT", "ISC", "0BSD", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "(Apache-2.0 AND MIT)", "(MPL-2.0 OR Apache-2.0)"]);
/** Has a use restriction of its own, accepted for these two only (the map). */
const HIPPOCRATIC = ["@react-leaflet/core", "react-leaflet"];

const libraries = collect();
const nameOf = (/** @type {string} */ id) => id.slice(0, id.lastIndexOf("@"));

describe("the libraries a browser gets", () => {
  it("come under a licence we have read (a new one goes to Sapir first)", () => {
    const other = libraries.filter(({ licence }) => !READ.has(licence));
    expect(other.map(({ id, licence }) => `${nameOf(id)} (${licence})`)).toEqual(
      HIPPOCRATIC.map((name) => `${name} (Hippocratic-2.1)`),
    );
  });

  it("are all in the published file, every direct one included", () => {
    const file = readFileSync(OUT, "utf8");
    expect(libraries.filter(({ id }) => !file.includes(`\n${id} (`))).toEqual([]);
    const names = new Set(libraries.map(({ id }) => nameOf(id)));
    expect(Object.keys(pkg.dependencies).filter((name) => !NOT_IN_BROWSER.has(name) && !names.has(name))).toEqual([]);
    expect(file).toContain("Hippocratic License");
  });

  // Named one by one: the test above compares the file with collect(), so it
  // cannot see a library that collect() itself leaves out (review, 26/12).
  it("include the parts of Sentry and Next that run in the browser", () => {
    const names = libraries.map(({ id }) => nameOf(id));
    const sentry = Object.keys(sentryBrowser.dependencies);
    expect(["@swc/helpers", ...sentry].filter((name) => !names.includes(name))).toEqual([]);
  });
});
