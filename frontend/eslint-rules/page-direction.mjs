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
 * `arrow-follows-page`: an arrow or caret to a side (Phosphor's ArrowLeft,
 * CaretRight…) carries a class that turns it by direction (`ltr:rotate-180`),
 * or it points back on one of the two languages: eleven «go on» arrows pointed
 * left on /en until 25/12/2026. A className built at run time passes: a gallery
 * arrow keeps its physical side there.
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

const SIDE_ICON = /^(Arrow|Caret)(Circle|Double|Square|Fat|Bend|Elbow|U|Line)?(Left|Right)$/;
const TURNS = /\b(rtl|ltr):|scale-x-/;

const arrowFollowsPage = {
  meta: {
    type: "problem",
    docs: { description: "An arrow to a side turns with the page's direction" },
    schema: [],
    messages: {
      fixed: "This arrow points the same way in Hebrew and in English, so it points back on one of them. Add ltr:rotate-180 to a left arrow, rtl:rotate-180 to a right one.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(n) {
        if (n.name.type !== "JSXIdentifier" || !SIDE_ICON.test(n.name.name)) return;
        const attr = n.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
        const value = attr?.value;
        if (value && value.type !== "Literal") return;
        if (!TURNS.test(String(value?.value ?? ""))) context.report({ node: n, messageId: "fixed" });
      },
    };
  },
};

export default { rules: { "no-pinned-rtl": noPinnedRtl, "arrow-follows-page": arrowFollowsPage } };
