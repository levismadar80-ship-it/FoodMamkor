#!/usr/bin/env node
// @ts-check
// Module:   third-party-licenses-build-check
// Purpose:  Fail the CI build when the built site sends a visitor's browser a
//           library that public/third-party-licenses.txt does not name. The page
//           is made from a rule written by hand (third-party-licenses.mjs); this
//           reads the built site itself, so the rule cannot leave one out
//           quietly, as it did with ten of them until 26/12/2026.
// How:      in CI next.config.js writes a source map for each browser file; a map
//           lists the files that went in, by path. Read, then deleted.
// Touches:  reads and deletes .next/static/**/*.map.
// Does NOT: look at the server's code, or fail for a library the page names and
//           the browser does not get (one licence too many harms nobody).
// Runs:     as `postbuild`, in CI only, like static-routes-guard.mjs; exits 0 on
//           Vercel, whose build makes no maps. By hand: CI=1 npm run build.
// History:  MEH-4467 (creation, Sapir 26/12/2026).
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collect } from "./third-party-licenses.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STATIC = path.join(ROOT, ".next/static");

/** posthog-js names its own parts by folder, @formatjs its generated data. Used
 * only while no real package of that name is installed. */
const PART_OF = new Map([
  ["browser-common", "@posthog/browser-common"],
  ["core", "@posthog/core"],
  ["types", "@posthog/types"],
  ["@formatjs_generated/unicode", "@formatjs/icu-skeleton-parser"],
  ["@formatjs_generated/cldr.core", "@formatjs/icu-messageformat-parser"],
]);

/** The library a source path belongs to, or null for our own code.
 * @param {string} source @returns {string | null} */
export function libraryOf(source) {
  const compiled = source.match(/node_modules\/next\/dist\/compiled\/((?:@[^/]+\/)?[^/]+)/);
  if (compiled) return `next:${compiled[1]}`;
  const at = source.lastIndexOf("node_modules/");
  if (at < 0) return null;
  const [scope, name] = source.slice(at + "node_modules/".length).split("/");
  const library = scope.startsWith("@") ? `${scope}/${name}` : scope;
  const parent = existsSync(path.join(ROOT, "node_modules", library)) ? undefined : PART_OF.get(library);
  return parent ?? library;
}

/** Libraries in the maps that the page does not name.
 * @param {string[]} sources @param {string[]} ids @returns {string[]} */
export function missing(sources, ids) {
  const onPage = new Set(
    ids.map((id) => {
      const at = id.lastIndexOf("@");
      return id.startsWith("inside-next-", at + 1) ? `next:${id.slice(0, at)}` : id.slice(0, at);
    }),
  );
  const libraries = new Set(sources.map(libraryOf).filter((library) => library !== null));
  return [...libraries].filter((library) => !onPage.has(library)).sort();
}

function main() {
  if (process.env.VERCEL_ENV || !process.env.CI) return 0;
  const files = existsSync(STATIC) ? readdirSync(STATIC, { recursive: true }).map(String) : [];
  const maps = files.filter((file) => file.endsWith(".map")).map((file) => path.join(STATIC, file));
  /** @type {string[]} */
  const sources = maps.flatMap((file) => {
    const map = JSON.parse(readFileSync(file, "utf8"));
    return [map, ...(map.sections ?? []).map((/** @type {any} */ section) => section.map)].flatMap((part) => part.sources ?? []);
  });
  for (const file of maps) rmSync(file);
  // Control: without Next's own code in the maps, a pass would prove nothing.
  if (!sources.some((source) => libraryOf(source) === "next")) {
    console.error("third-party-licenses-build-check: no library found in the source maps, so nothing was checked (next.config.js productionBrowserSourceMaps)");
    return 1;
  }
  const absent = missing(sources, collect().map(({ id }) => id));
  if (absent.length > 0) {
    console.error(
      `third-party-licenses-build-check: the browser gets these, and the licence page does not name them: ${absent.join(", ")}. ` +
        "Add them in scripts/third-party-licenses.mjs (next:<name> = Next's compiled copy).",
    );
    return 1;
  }
  console.log(`third-party-licenses-build-check: every library in ${maps.length} browser files is on the licence page`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
