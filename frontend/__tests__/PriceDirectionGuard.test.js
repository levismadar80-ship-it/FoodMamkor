/**
 * A price is printed in the page's direction, so ₪ sits on the same side of
 * the number everywhere (design call 24/12/2026, skills sweep finding 17:
 * some screens drew «13 ₪» with the sign right of the number and others left).
 *
 * Fails a JSX element that forces dir="ltr" (also `cond ? "ltr" : …`) around a
 * formatter call or a price value, a <bdi> with no dir around one (a price has
 * no letters, so «auto» is left-to-right), and a price wrapped in FSI (\u2068)
 * inside a sentence, for the same reason. Source-text guard: nothing runs a layout
 * here. Fields (<input>, <Input>) keep ltr for typing digits and are skipped.
 *
 * Blind spot: a price passed in under another name (`{value}`), and CSS
 * `direction: ltr`.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const PRICE_CALL = /^(formatPrice|formatPriceRange|formatAgorot|shekels)$/;
const PRICE_NAME = /^(price|numericPrice|priceText|worth|amount)$/;
// The currency sign itself inside a forced-ltr element is a forced price too.
const SIGN = "currencySymbol";
const FIELD = /^(input|Input|textarea|Textarea)$/;

export function forcedLtrPrices(src) {
  // Every hit needs one of these in the text. Parsing only such files keeps the
  // whole-tree check far from the 5 s limit on a busy machine.
  if (!/["']ltr["']|<bdi|2068|\u2068/.test(src)) return [];
  // And one of these, or there is no price to find (`price` also covers t("…price…")).
  if (!/price|formatAgorot|shekels|currencySymbol|worth|amount/i.test(src)) return [];
  const ast = parse(src, { sourceType: "module", plugins: ["jsx", "typescript"], errorRecovery: true });
  const hits = [];
  traverse(ast, {
    TemplateLiteral(p) {
      const { quasis, expressions, loc } = p.node;
      expressions.forEach((x, i) => {
        const priced = x.type === "CallExpression" && PRICE_CALL.test(x.callee.name ?? "");
        if (priced && quasis[i].value.cooked?.endsWith("\u2068")) hits.push(loc?.start.line);
      });
    },
    JSXElement(p) {
      const op = p.node.openingElement;
      const name = op.name.type === "JSXIdentifier" ? op.name.name : "";
      if (FIELD.test(name)) return;
      const dir = op.attributes.find((a) => a.type === "JSXAttribute" && a.name?.name === "dir");
      const autoBdi = name === "bdi" && !dir;
      if (!autoBdi && (!dir?.value || !/["']ltr["']/.test(src.slice(dir.value.start, dir.value.end)))) return;
      let price = false;
      for (const child of p.get("children")) {
        if (child.type !== "JSXExpressionContainer") continue;
        const x = child.node.expression;
        // `soldOut ? … : priceText` and `a && price` show one of their branches.
        const branches = (n) =>
          n.type === "ConditionalExpression"
            ? [...branches(n.consequent), ...branches(n.alternate)]
            : n.type === "LogicalExpression"
              ? [...branches(n.left), ...branches(n.right)]
              : [n];
        for (const b of branches(x)) {
          const named = b.type === "MemberExpression" ? b.property : b;
          if (named.type === "Identifier" && (PRICE_NAME.test(named.name) || named.name === SIGN)) price = true;
        }
        const look = (n) => {
          if (n?.type !== "CallExpression" || n.callee.type !== "Identifier") return;
          const a0 = n.arguments[0];
          if (PRICE_CALL.test(n.callee.name)) price = true;
          if (n.callee.name === "t" && a0?.type === "StringLiteral" && /price/.test(a0.value)) price = true;
        };
        look(x);
        child.traverse({ CallExpression: (c) => look(c.node), noScope: true });
      }
      if (price) hits.push(op.loc?.start.line);
    },
    // Names are matched as written, so the scope tables (most of the time) are not built.
    noScope: true,
  });
  return hits;
}

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("forcedLtrPrices (self-test)", () => {
  it("sees a formatter call, a price variable and a conditional ltr", () => {
    expect(forcedLtrPrices(`const a = <span dir="ltr">{formatPrice(4)}</span>;`)).toHaveLength(1);
    expect(forcedLtrPrices(`const a = <span dir="ltr">{price}</span>;`)).toHaveLength(1);
    expect(forcedLtrPrices(`const a = <span dir={x ? "ltr" : undefined}>{price}</span>;`)).toHaveLength(1);
  });

  it("sees a price in a <bdi> with no dir, and one wrapped in FSI", () => {
    expect(forcedLtrPrices(`const a = <bdi>{formatPrice(4)}</bdi>;`)).toHaveLength(1);
    expect(forcedLtrPrices(`const a = <bdi>{seg.amount}</bdi>;`)).toHaveLength(1);
    expect(forcedLtrPrices("const a = t('k', { price: `\\u2068${formatPrice(4)}\\u2069` });")).toHaveLength(1);
  });

  it("sees a price behind a conditional, and the currency sign itself", () => {
    expect(forcedLtrPrices(`const a = <span dir={s ? undefined : "ltr"}>{s ? t("sold_out") : priceText}</span>;`)).toHaveLength(1);
    expect(forcedLtrPrices(`const a = <span dir="ltr">{Number(p)} {MARKET.currencySymbol}</span>;`)).toHaveLength(1);
  });

  it("leaves fields, phone numbers and unforced prices alone", () => {
    expect(forcedLtrPrices(`const a = <Input dir="ltr" value={price} />;`)).toHaveLength(0);
    expect(forcedLtrPrices(`const a = <bdi dir="ltr">{phone}</bdi>;`)).toHaveLength(0);
    expect(forcedLtrPrices(`const a = <span>{formatPrice(4)}</span>;`)).toHaveLength(0);
    expect(forcedLtrPrices(`const a = <bdi>{name}</bdi>;`)).toHaveLength(0);
  });
});

describe("no forced left-to-right price", () => {
  it("holds in app/ and components/", () => {
    const files = [...walk(path.join(ROOT, "app"), []), ...walk(path.join(ROOT, "components"), [])];
    expect(files.length).toBeGreaterThan(200);
    const hits = files.flatMap((f) =>
      forcedLtrPrices(fs.readFileSync(f, "utf8")).map((line) => `${path.relative(ROOT, f)}:${line}`),
    );
    expect(hits).toEqual([]);
  });
});
