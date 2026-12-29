/**
 * Module:   raw-spacing (`design-system/no-raw-spacing`, local ESLint plugin)
 * Purpose:  Space comes from the scale (`mt-3`, `gap-4`), not from a number
 *           typed on one screen (`mt-[13px]`). After Figma's «Check designs»
 *           and Atlassian's `use-tokens-space`. Sapir 27/12/2026, MEH-4467.
 * Does NOT: report a length that has no place on the scale: `calc()`, `min()`,
 *           `var()`, a percentage or a screen unit, `em` (it follows the letters
 *           beside it), or `mm` (printed pages).
 *           Does NOT read `style` or the CSS files.
 * Related:  design-system.mjs, scripts/checks/eslint-ratchet.mjs (the gate).
 */
const RAW = /(?<=^|[\s:!])-?(?:[mp][xytbse]?|gap(?:-[xy])?|space-[xy])-\[-?[\d.]+(?:px|rem)\](?=$|\s)/g;

export const noRawSpacing = {
  meta: {
    type: "suggestion",
    docs: { description: "A space typed by hand instead of taken from the scale" },
    schema: [],
    messages: {
      raw: "`{{cls}}` is a space typed by hand. Take the nearest step of the scale (1 = 4px: mt-3 is 12px, mt-4 is 16px). A bar that must not grow with the phone's text size keeps its px: eslint-disable-next-line with that reason.",
    },
  },
  create(context) {
    const check = (node, text) => {
      for (const [cls] of text.matchAll(RAW)) context.report({ node, messageId: "raw", data: { cls } });
    };
    return {
      Literal: (node) => typeof node.value === "string" && check(node, node.value),
      TemplateElement: (node) => check(node, node.value.cooked ?? ""),
    };
  },
};
