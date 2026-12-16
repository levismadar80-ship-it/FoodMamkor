/**
 * MEH-4605 #6 — one <main> per page.
 *
 * app/[locale]/layout.js renders <main id="main-content"> around every page
 * (the skip link's target). A page or component that renders its own <main>
 * nests a second main landmark inside it: the category, region, diet and
 * holiday pages did (LandingListingPage + three inline copies), and so did
 * the organizer page, /my-orders, the error boundary and two print cards.
 * Screen readers then announce two "main" regions and landmark navigation
 * lands on the inner one.
 *
 * The check parses every .js/.jsx under app/ and components/ and fails on a
 * JSX <main> element anywhere except the two documents that own the landmark.
 * Comments that mention <main> are not elements and do not count.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");

// The only files allowed to render <main>: the locale layout (every page) and
// global-not-found, which renders its own <html> outside that layout.
const OWNERS = new Set(["app/[locale]/layout.js", "app/global-not-found.js"]);

export function mainElementLines(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const lines = [];
  traverse(ast, {
    JSXOpeningElement(p) {
      if (p.node.name.type === "JSXIdentifier" && p.node.name.name === "main") lines.push(p.node.loc.start.line);
    },
  });
  return lines;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(jsx|js)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) out.push(full);
  }
  return out;
}

describe("MEH-4605: one main landmark per page", () => {
  it("the detector sees a JSX <main> and ignores one in a comment", () => {
    expect(mainElementLines("export default () => <main className=\"x\">a</main>;")).toEqual([1]);
    expect(mainElementLines("// <main> lives in the layout\nexport default () => <div>a</div>;")).toEqual([]);
  });

  it("the locale layout still owns <main id=\"main-content\">", () => {
    const src = fs.readFileSync(path.join(ROOT, "app/[locale]/layout.js"), "utf8");
    expect(mainElementLines(src).length).toBe(1);
    expect(src).toMatch(/<main id="main-content"/);
  });

  it("no page or component under the layout renders a second <main>", () => {
    const offenders = [];
    for (const dir of ["app", "components"]) {
      for (const file of walk(path.join(ROOT, dir))) {
        const rel = path.relative(ROOT, file).split(path.sep).join("/");
        if (OWNERS.has(rel)) continue;
        const src = fs.readFileSync(file, "utf8");
        // Most modules cannot contain the JSX landmark. Avoid parsing their
        // full AST; the train grew this tree enough for the old scan to time
        // out on a loaded CI worker.
        if (!src.includes("<main")) continue;
        const lines = mainElementLines(src);
        if (lines.length) offenders.push(`${rel}:${lines.join(",")}`);
      }
    }
    expect(offenders, "render a <div> — app/[locale]/layout.js already renders <main id=\"main-content\">").toEqual([]);
    // Parsing every file under app/ and components/ took 5.7s on a loaded CI
    // shard, past vitest's 5s default.
  }, 60_000);
});
