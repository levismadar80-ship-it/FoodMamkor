/**
 * page-direction: a public screen takes its direction from <html dir>, set per
 * language in app/[locale]/layout.js. A component that pins right-to-left on
 * itself is laid out backwards on /en: the map's filter row, its list cards
 * and the filter sheet stayed right-to-left there until 24/12/2026.
 *
 * Reports a constant `dir="rtl"` in JSX and a constant `direction: "rtl"` in
 * an object (an inline style). A computed value (`dir={isEn ? "ltr" : "rtl"}`)
 * passes. Files that render Hebrew only are listed in eslint.config.mjs.
 *
 * What it cannot see: a physical class (text-right; rtl-logical-props-guard
 * covers margins and positions), a direction set in a stylesheet, one that
 * reaches the element through a variable or a spread, and maths that assumes
 * a row scrolls from the right.
 */
const isRtl = (n) =>
  !!n &&
  ((n.type === "Literal" && n.value === "rtl") ||
    (n.type === "TemplateLiteral" && n.expressions.length === 0 && n.quasis[0].value.cooked === "rtl") ||
    (n.type === "JSXExpressionContainer" && isRtl(n.expression)));

const noPinnedRtl = {
  meta: {
    type: "problem",
    docs: { description: "A public component follows the page's direction" },
    schema: [],
    messages: {
      pinned: "This pins right-to-left, so the block is laid out backwards on /en. Drop it: <html dir> already sets the direction. Hebrew-only content belongs in the list in eslint.config.mjs.",
    },
  },
  create(context) {
    return {
      JSXAttribute(n) {
        if (n.name.type === "JSXIdentifier" && n.name.name === "dir" && isRtl(n.value)) context.report({ node: n, messageId: "pinned" });
      },
      Property(n) {
        const key = n.computed ? null : (n.key.name ?? n.key.value);
        if (key === "direction" && isRtl(n.value)) context.report({ node: n, messageId: "pinned" });
      },
    };
  },
};

export default { rules: { "no-pinned-rtl": noPinnedRtl } };
