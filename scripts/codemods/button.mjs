#!/usr/bin/env node
// @ts-check
/**
 * button — move a hand-written <button> onto ui/Pressable or ui/IconButton
 * (MEH-4467).
 *
 * Module:   scripts/codemods/button.mjs
 * Purpose:  The codemod half of «a component replacement ships a lint rule +
 *           a codemod» for `design-system/no-html-button`. A pure tag swap:
 *           the className stays the whole look, so no pixel moves.
 *           - icon-only (its children are one JSX element and it has a
 *             literal or expression `aria-label`) → `<IconButton label=…>`
 *           - everything else that is not a pill → `<Pressable>`
 *           - a state chip (`--chips`): a toggle, tab or filter whose filled
 *             look exists only while it is on → `<Pressable>`. It is one when
 *             it carries aria-pressed / aria-checked / aria-selected /
 *             aria-current or role tab|switch|radio, or when its className is
 *             an expression whose static part is not a pill and has no
 *             text-white (the fill lives only inside a condition). Same tag
 *             swap, no pixel moves.
 * Does NOT: touch a pill (filled primary, outlined, danger, secondary
 *           recipe): those belong on ui/Button variants, a visible change
 *           made by hand. Pills stay raw, so the lint count keeps pointing
 *           at them. A `<motion.button>` is not a raw element and is left.
 * type:     a native button submits a form; ui/Pressable and ui/IconButton
 *           default to type="button". With no `type`, the codemod writes
 *           type="submit" when the button has no onClick (it can only be a
 *           submit) or the file renders a <form>; otherwise the default is
 *           right. The count of each is printed.
 * Usage:    node scripts/codemods/button.mjs [--dry] [--no-icon] [--chips] <file>…
 * Related:  frontend/components/ui/Pressable.jsx, ui/IconButton.jsx,
 *           frontend/eslint-rules/design-system.mjs, scripts/codemods/html-field.mjs.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../frontend/package.json"));
const { parse } = require("@babel/parser");

/** @param {string} c */
export function isPill(raw) {
  // The three recipes __tests__/ButtonPrimitiveGuard.test.js counts. A state
  // prefix (hover:border-primary) is not the resting look, so it is dropped
  // first: a neutral chip that turns green on hover is not a pill.
  const c = raw.replace(/["'`{}]/g, " ").split(/\s+/).filter((x) => !x.includes(":")).join(" ");
  const t = c.split(/\s+/);
  if (t.includes("text-white") && (t.includes("bg-primary") || t.includes("bg-danger-600"))) return true;
  if (t.includes("border-primary") && t.includes("text-primary")) return true;
  if (!/rounded-full/.test(c)) return /bg-(danger|red)-[0-9]+/.test(c) && /text-white/.test(c);
  if (/bg-(action-primary|primary|danger-[0-9]+)(?![/-])/.test(c) && /text-white/.test(c)) return true;
  if (/(^|\s)border(\s|$)/.test(c) && /border-(action-primary|primary)(\s|$)/.test(c) && /px-[4-6]/.test(c)) return true;
  if (/bg-(danger-[0-9]+)(\s|$)/.test(c) && /text-white/.test(c)) return true;
  return false;
}

/** @param {any} node @param {(n:any)=>void} fn */
function walk(node, fn) {
  if (!node || typeof node.type !== "string") return;
  fn(node);
  for (const k of Object.keys(node)) {
    if (k === "loc" || k === "start" || k === "end") continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((c) => walk(c, fn));
    else if (v && typeof v.type === "string") walk(v, fn);
  }
}

/** @param {any} open @param {string} name */
const attrOf = (open, name) => open.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === name);

/** The classes of a className: a literal, or the literal parts of a template / cn() call. @param {any} a @param {string} src */
function classText(a, src) {
  if (!a || !a.value) return "";
  return src.slice(a.value.start, a.value.end);
}

const STATE_ATTRS = ["aria-pressed", "aria-checked", "aria-selected", "aria-current"];

/** A toggle / tab / filter chip: its fill shows its state, not an action. @param {any} open @param {string} src */
export function isStateChip(open, src) {
  if (STATE_ATTRS.some((name) => attrOf(open, name))) return true;
  const role = attrOf(open, "role");
  if (role && role.value && role.value.type === "StringLiteral" && /^(tab|switch|radio)$/.test(role.value.value)) return true;
  const cls = attrOf(open, "className");
  const e = cls && cls.value && cls.value.type === "JSXExpressionContainer" ? cls.value.expression : null;
  if (!e || e.type !== "TemplateLiteral" || !e.expressions.some((x) => x.type === "ConditionalExpression")) return false;
  const statics = e.quasis.map((q) => q.value.cooked).join(" ");
  // A fill in EVERY branch (primary vs danger) is an action, not a chip.
  const branches = e.expressions
    .filter((x) => x.type === "ConditionalExpression")
    .flatMap((x) => [x.consequent, x.alternate])
    .map((b) => (b.type === "StringLiteral" ? b.value : ""));
  if (branches.length && branches.every((b) => /(^|\s)text-white(\s|$)/.test(b))) return false;
  // Both branches filled (a static text-white) is an action whose colour
  // follows its outcome (reject → danger), not a chip.
  return !/(^|\s)text-white(\s|$)/.test(statics) && !isPill(statics);
}

/** @param {any} n */
function isIconOnly(n) {
  const kids = n.children.filter((c) => !(c.type === "JSXText" && !c.value.trim()));
  return kids.length === 1 && kids[0].type === "JSXElement" && /^[A-Z]/.test(kids[0].openingElement.name.name || "");
}

/** @param {string} out @param {string} comp */
function addImport(out, comp) {
  if (new RegExp(`from ["']@/components/ui/${comp}["']`).test(out)) return out;
  const imports = [...out.matchAll(/^import[^;]*;[ \t]*$/gm)];
  const last = imports[imports.length - 1];
  const line = `import ${comp} from "@/components/ui/${comp}";`;
  return last ? out.slice(0, last.index + last[0].length) + "\n" + line + out.slice(last.index + last[0].length) : line + "\n" + out;
}

/** @param {string} src @param {{ noIcon?: boolean, chips?: boolean }} [opts] */
export function transform(src, opts = {}) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const hasForm = /<form[\s>]/.test(src);
  /** @type {{start:number,end:number,text:string}[]} */
  const edits = [];
  const stats = { pressable: 0, icon: 0, pill: 0, submit: 0, chip: 0 };
  walk(ast, (n) => {
    if (n.type !== "JSXElement") return;
    const open = n.openingElement;
    if (open.name.type !== "JSXIdentifier" || open.name.name !== "button") return;
    const chip = Boolean(opts.chips) && isStateChip(open, src);
    if (!chip && isPill(classText(attrOf(open, "className"), src))) { stats.pill++; return; }
    if (chip) stats.chip++;
    const aria = attrOf(open, "aria-label");
    const icon = !opts.noIcon && aria && aria.value && isIconOnly(n);
    const comp = icon ? "IconButton" : "Pressable";
    let head = comp;
    if (!attrOf(open, "type") && (!attrOf(open, "onClick") || hasForm)) { head += ' type="submit"'; stats.submit++; }
    edits.push({ start: open.name.start, end: open.name.end, text: head });
    if (icon) edits.push({ start: aria.start, end: aria.end, text: `label=${src.slice(aria.value.start, aria.value.end)}` });
    if (n.closingElement) edits.push({ start: n.closingElement.name.start, end: n.closingElement.name.end, text: comp });
    stats[icon ? "icon" : "pressable"]++;
  });
  if (!edits.length) return { out: src, stats };
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (stats.pressable) out = addImport(out, "Pressable");
  if (stats.icon) out = addImport(out, "IconButton");
  return { out, stats };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dry = process.argv.includes("--dry");
  // --no-icon: keep icon buttons on Pressable (with their aria-label), for a
  // file whose icon sits in an overflow scroller, where .tap-area's ::before
  // could add to the scroll area.
  const noIcon = process.argv.includes("--no-icon");
  const chips = process.argv.includes("--chips");
  for (const f of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(f, "utf8");
    const { out, stats } = transform(src, { noIcon, chips });
    if (!dry && out !== src) writeFileSync(f, out);
    console.log(`${f}\t${JSON.stringify(stats)}`);
  }
}
