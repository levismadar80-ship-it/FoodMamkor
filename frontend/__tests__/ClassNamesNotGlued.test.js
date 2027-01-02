/**
 * MEH-4821: a class string split over two lines with «+» and no space between
 * them makes one unknown class out of two («h-12ps-5»). The header's search
 * field lost its height and its padding that way, and no test read the page's
 * look: only a picture before and after showed it.
 *
 * Cannot see: a space missing beside `${…}`, whose value is not in the file.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

const ROOT = path.resolve(__dirname, "..");
const CLASS = /(^|\s)(-?[a-z]+:)*(flex|grid|block|hidden|absolute|relative|w-|h-|p[xytbse]?-|m[xytbse]?-|text-|bg-|border|rounded|gap-|items-|justify-|min-|max-|shrink|transition|inline|z-)[\w\-[\].%/]*(\s|$)/;

/** @param {any} n @returns {string | null} */
const first = (n) => (n.type === "StringLiteral" ? n.value : n.type === "TemplateLiteral" ? n.quasis[0].value.cooked : n.type === "BinaryExpression" ? first(n.left) : null);
/** @param {any} n @returns {string | null} */
const last = (n) => (n.type === "StringLiteral" ? n.value : n.type === "TemplateLiteral" ? n.quasis.at(-1).value.cooked : n.type === "BinaryExpression" ? last(n.right) : null);

/** @param {string} src */
function glued(src) {
  /** @type {string[]} */
  const hits = [];
  /** @param {any} n */
  const visit = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (n.type === "BinaryExpression" && n.operator === "+") {
      const a = last(n.left), b = first(n.right);
      if (a && b && /\S$/.test(a) && /^\S/.test(b) && CLASS.test(a) && CLASS.test(b)) hits.push(`${n.right.loc.start.line}: ${a.slice(-20)}|${b.slice(0, 20)}`);
    }
    for (const [k, v] of Object.entries(n)) if (k !== "loc" && !k.endsWith("omments")) visit(v);
  };
  visit(parse(src, { sourceType: "module", plugins: ["jsx"] }).program);
  return hits;
}

/** @param {string} dir @returns {string[]} */
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "generated" ? [] : walk(path.join(dir, e.name))) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

describe("class names joined with «+»", () => {
  it("self-test: a missing space is caught, a kept one is not", () => {
    expect(glued('const a = `${x} gap-3 h-12` +\n "ps-5 flex";')).toHaveLength(1);
    expect(glued('const a = `${x} gap-3 h-12 ` +\n "ps-5 flex";')).toEqual([]);
  });
  it("keep a space between the parts", () => {
    const files = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.length).toBeGreaterThan(500);
    const found = files.flatMap((f) => glued(fs.readFileSync(f, "utf8")).map((h) => `${path.relative(ROOT, f)}:${h}`));
    expect(found).toEqual([]);
  }, 60_000);
});
