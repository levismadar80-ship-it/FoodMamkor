// @ts-check
// Module:   ThirdPartyLicenses.test
// Purpose:  A library whose licence nobody has read does not ship. The page
//           itself, public/third-party-licenses.txt, is made at every install.
// Does NOT: read the licence text, or look at libraries that stay on the server
//           (docs/audits/dependency-licenses.md).
// Related:  scripts/third-party-licenses.mjs, third-party-licenses-build-check.mjs, scripts/postinstall.mjs.
// History:  MEH-4467 (creation; 26/12/2026 the page became generated).
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NOT_IN_BROWSER, OUT, collect } from "../scripts/third-party-licenses.mjs";
import { missing } from "../scripts/third-party-licenses-build-check.mjs";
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

// The CI build runs this on the real source maps; here, on paths copied from
// the maps of the build of 26/12/2026.
describe("the check of the built site against the page", () => {
  const FROM_THE_BUILD = [
    "turbopack:///[project]/components/ui/Input.jsx",
    "turbopack:///[project]/node_modules/core/dist/types.mjs",
    "turbopack:///[project]/node_modules/node_modules/.pnpm/@sentry+rrweb@2.48.2/node_modules/@sentry/rrweb/dist/canvas-manager-BIdqRjg7.js",
    "turbopack:///[project]/node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js",
  ];
  const ids = libraries.map(({ id }) => id);

  it("passes when the page names every library", () => {
    expect(missing(FROM_THE_BUILD, ids)).toEqual([]);
  });

  it("names a library the page leaves out, also one inside Next or Sentry", () => {
    expect(missing([...FROM_THE_BUILD, "turbopack:///[project]/node_modules/@new/lib/index.js"], ids)).toEqual(["@new/lib"]);
    const without = ids.filter((id) => !id.startsWith("react-dom@inside") && !id.startsWith("@sentry/rrweb@"));
    expect(missing(FROM_THE_BUILD, without)).toEqual(["@sentry/rrweb", "next:react-dom"]);
  });

  // Sentry makes and uploads the live site's own maps only while the option is
  // unset; `false` would leave us with unreadable errors (review, 26/12).
  it("asks for source maps in CI only, and leaves the option unset on Vercel", () => {
    const option = (/** @type {Record<string, string>} */ env) =>
      execFileSync(process.execPath, ["-e", 'const c = require("./next.config.js"); process.stdout.write("=" + (c.default ?? c).productionBrowserSourceMaps)'], {
        cwd: path.resolve(__dirname, ".."),
        env: { PATH: process.env.PATH ?? "", NODE_ENV: "production", NEXT_PUBLIC_API_URL: "https://api.example.test", ...env },
      }).toString().split("=").pop();
    expect(option({ CI: "1" })).toBe("true");
    expect(option({ CI: "1", VERCEL_ENV: "production" })).toBe("undefined");
  });
});
