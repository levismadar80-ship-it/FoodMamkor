/**
 * Module:   plain_quotes (JavaScript half)
 * Purpose:  «…» becomes plain " in the frontend's string literals and JSX text;
 *           with --check, only lists the places as file:line.
 * Does NOT: touch comments, a screen's own regexes, test titles (a title names a screenshot
 *           and a CI shard), or lists of punctuation marks.
 * Related:  scripts/codemods/plain_quotes.py (the entry point; run that one).
 * History:  MEH-4467 (creation).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ts = createRequire(path.join(ROOT, "frontend/package.json"))("typescript");
const K = ts.SyntaxKind;
const check = process.argv.includes("--check");
const SCREENS = ["app", "components", "lib", "hooks"].flatMap((d) => ["js", "jsx", "ts", "tsx"].map((e) => `frontend/${d}/*.${e}`));
const TESTS = ["frontend/__tests__/*", "frontend/e2e/*"];
const TITLES = new Set(["it", "test", "describe", "step"]);

const files = execFileSync("git", ["ls-files", "-z", "--", ...SCREENS, ...(check ? [] : TESTS)], { cwd: ROOT, maxBuffer: 1e8 })
  .toString().split("\0").filter((f) => /\.[jt]sx?$/.test(f) && !f.includes("/generated/"));

/** it("…"), test.describe("…"), it.each([...])("…") @param {any} node */
function isTitle(node) {
  let at = node;
  while (at.parent && (ts.isTemplateExpression(at.parent) || ts.isTemplateSpan(at.parent) || ts.isBinaryExpression(at.parent))) at = at.parent;
  const call = at.parent;
  if (!call || !ts.isCallExpression(call) || call.arguments[0] !== at) return false;
  let fn = call.expression;
  while (ts.isPropertyAccessExpression(fn) || ts.isCallExpression(fn) || ts.isTaggedTemplateExpression(fn)) fn = fn.expression ?? fn.tag;
  return ts.isIdentifier(fn) && TITLES.has(fn.text);
}

/** @param {string} raw @param {number} kind */
function fixed(raw, kind) {
  const inQuotes = kind === K.StringLiteral && raw[0] === '"';
  return raw.replace(/[«»]/g, inQuotes ? '\\"' : '"');
}

const TEXT = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.JsxText]);
const found = [];
for (const file of files) {
  const full = path.join(ROOT, file);
  const source = readFileSync(full, "utf8");
  if (!/[«»]/.test(source)) continue;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  /** @type {[number, number, string][]} */
  const edits = [];
  /** @param {any} node */
  const visit = (node) => {
    if (TEXT.has(node.kind)) {
      const from = node.kind === K.JsxText ? node.pos : node.getStart(tree);
      const raw = source.slice(from, node.end);
      const alone = node.kind === K.StringLiteral && /^.[«»].$/.test(raw);
      if (/[«»]/.test(raw) && !alone && !isTitle(node) && !/^.(vitest|pytest):/.test(raw)) {
        // An attribute (title="…") has no escapes, and ESLint wants the entity in JSX text.
        const entity = node.kind === K.JsxText || (node.kind === K.StringLiteral && ts.isJsxAttribute(node.parent));
        edits.push([from, node.end, entity ? raw.replace(/[«»]/g, "&quot;") : fixed(raw, node.kind)]);
        found.push(`${file}:${tree.getLineAndCharacterOfPosition(from).line + 1}`);
      }
    }
    // A test's regex looks for the text on the screen, so it moves with it.
    if (!check && node.kind === K.RegularExpressionLiteral && /[«»]/.test(node.getText(tree))) {
      const raw = node.getText(tree);
      const plain = raw.replace(/\[(?:\\.|[^\]\\])*\]/g, (set) => (set.includes('"') ? set.replace(/[«»]/g, "") : set.replace(/[«»]/, '"').replace(/[«»]/g, "")));
      if (file.startsWith("frontend/__tests__/") || file.startsWith("frontend/e2e/")) {
        edits.push([node.getStart(tree), node.end, plain.replace(/[«»]/g, '"')]);
        found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.pos).line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  if (check || !edits.length) continue;
  let out = source;
  for (const [from, to, text] of edits.reverse()) out = out.slice(0, from) + text + out.slice(to);
  writeFileSync(full, out);
}
process.stdout.write(found.length ? `${found.join("\n")}\n` : "");
process.exit(check && found.length ? 1 : 0);
