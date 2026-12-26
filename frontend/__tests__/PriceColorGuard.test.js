/**
 * A price is always the dark text colour, never gold or green (Sapir
 * 24/12/2026; docs/DESIGN.md «Prices»). Gold stays on small labels, borders
 * and the logo.
 *
 * A lint rule, written as a test so it runs with the unit suite: it reads the
 * JSX of app/ and components/ and, for every price (a formatter call or
 * <ProductPrice>), climbs to the nearest element that sets a text colour. An
 * accent colour there fails.
 *
 * It also reads `{price}` (a prop or a variable by that name) and a message
 * whose key ends in `price`. Blind spots: a price in a variable of another
 * name, and a colour that comes from one (`${tone}`). A price inside a link or a button keeps
 * the colour of that control, and a price inside a sentence (a `t()` value:
 * «from 6 units, 12₪ each») is part of a coloured note. Neither is a price
 * tag, so both are skipped.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const SKIP = /__tests__|\.(test|spec)\.|node_modules|\.next/;
const PRICE_CALL = /^(formatPrice|formatPriceRange|formatAgorot|shekels|shekelsText|priceDisplay|priceLabelText)$/;
const PRICE_COMPONENT = /^(ProductPrice|PriceLabel)$/;
const CONTROL = /^(a|button|Link|Button)$/;
const TEXT_COLOR = /(?:^|\s)text-(text|fg-muted|muted|white|background|surface|accent|gold-deep|honey|primary|primary-dark|green-\d+|action-primary-hover|action-primary|state-selected|gold-on-dark|error|danger-\d+|warning-\d+)(?=[\s/]|$)/g;
const COLOURED = /^(accent|gold-deep|honey|primary|primary-dark|green-\d+|action-primary|action-primary-hover|state-selected|gold-on-dark)$/;
// `t("row.price", …)`: a message that is only the price. `{price}`: a prop or a variable that holds one.
const PRICE_KEY = /(^|[._])price$/;
const PRICE_NAME = /^(price|.*Price)$/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP.test(p)) continue;
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

function classText(opening) {
  const attr = opening.attributes.find((a) => a.type === "JSXAttribute" && a.name?.name === "className");
  const parts = [];
  const visit = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "StringLiteral") parts.push(n.value);
    else if (n.type === "TemplateElement") parts.push(n.value.raw);
    for (const [k, v] of Object.entries(n)) {
      if (k === "loc") continue;
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v === "object" && v.type) visit(v);
    }
  };
  visit(attr?.value);
  return parts.join(" ");
}

/** Lines of the elements that paint a price in an accent colour. */
export function colouredPrices(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx", "typescript"], errorRecovery: true });
  const hits = new Set();
  const check = (p) => {
    // A price passed as a prop (aria-label, a t() value in an attribute) is not drawn here.
    for (let cur = p.parentPath; cur; cur = cur.parentPath) {
      if (cur.isJSXAttribute()) return;
      if (cur.isCallExpression() && /^t[A-Z]?\w*$/.test(cur.node.callee.name ?? "")) return;
      if (cur.isFunction() && !cur.parentPath.isCallExpression()) return;
      if (!cur.isJSXElement()) continue;
      const op = cur.node.openingElement;
      if (CONTROL.test(op.name.name ?? "")) return;
      const colours = [...classText(op).matchAll(TEXT_COLOR)].map((m) => m[1]);
      if (!colours.length) continue;
      if (colours.some((c) => COLOURED.test(c))) hits.add(op.loc.start.line);
      return;
    }
  };
  traverse(ast, {
    CallExpression(p) {
      if (p.node.callee.type !== "Identifier") return;
      if (PRICE_CALL.test(p.node.callee.name)) check(p);
      const key = p.node.arguments[0];
      if (/^t[A-Z]?\w*$/.test(p.node.callee.name) && key?.type === "StringLiteral" && PRICE_KEY.test(key.value)) check(p);
    },
    JSXExpressionContainer(p) {
      const e = p.node.expression;
      const name = e.type === "Identifier" ? e.name : e.type === "MemberExpression" ? e.property.name : "";
      if (PRICE_NAME.test(name ?? "")) check(p);
    },
    JSXElement(p) {
      if (PRICE_COMPONENT.test(p.node.openingElement.name.name ?? "")) check(p);
    },
  });
  return [...hits];
}

describe("colouredPrices (self-test)", () => {
  it("sees a gold price, a green one, and one coloured by a parent", () => {
    expect(colouredPrices(`const a = <p className="text-accent font-bold"><ProductPrice product={p} /></p>;`)).toHaveLength(1);
    expect(colouredPrices(`const a = <span className="text-primary">{formatPrice(4)}</span>;`)).toHaveLength(1);
    expect(colouredPrices(`const a = <p className="text-gold-deep"><span dir="ltr">{formatPrice(4)}</span></p>;`)).toHaveLength(1);
  });
  it("sees a price that comes as a prop, or as a message that is only the price", () => {
    expect(colouredPrices(`const a = <span className="text-primary">{price}</span>;`)).toHaveLength(1);
    expect(colouredPrices(`const a = <b className="text-primary">{t("row.price", { price })}</b>;`)).toHaveLength(1);
    expect(colouredPrices(`const a = <Row price={price} className="text-primary" />;`)).toHaveLength(0);
  });
  it("passes a dark price inside a coloured block, and a price in a button", () => {
    expect(colouredPrices(`const a = <p className="text-accent"><b className="text-text">{formatPrice(4)}</b></p>;`)).toHaveLength(0);
    expect(colouredPrices(`const a = <button className="text-primary">{formatPrice(4)}</button>;`)).toHaveLength(0);
    expect(colouredPrices(`const a = <p className="text-gold-deep">{t("bulk_offer", { price: formatPrice(4) })}</p>;`)).toHaveLength(0);
  });
});

describe("no price is drawn in gold or green", () => {
  it("app/ and components/", () => {
    let prices = 0;
    const hits = [];
    for (const dir of ["app", "components"])
      for (const file of walk(path.join(ROOT, dir))) {
        const src = fs.readFileSync(file, "utf8");
        if (!/price|shekels|agorot/i.test(src)) continue;
        prices += 1;
        for (const line of colouredPrices(src)) hits.push(`${path.relative(ROOT, file)}:${line}`);
      }
    expect(prices).toBeGreaterThan(20);
    expect(hits).toEqual([]);
  });
});
