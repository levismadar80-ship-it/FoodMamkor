// @ts-check
/**
 * Module:   lone-choices (test helper)
 * Purpose:  Finds, in what is on the screen, a control that asks for a choice
 *           with fewer than two real options (docs/DESIGN.md «Few or many»).
 *           An empty «choose…» line is not an option.
 * Does NOT: see a choice whose options all give the same list («הכל» beside one
 *           chip that holds everything), or a sort over one row:
 *           FewOrMany.test.jsx declares those per list (`controls`).
 * History:  MEH-4821 (creation, 31/12/2026)
 */

const named = (/** @type {Element} */ el, /** @type {string} */ kind) =>
  `${kind}: ${el.getAttribute("data-testid") || el.getAttribute("aria-label") || el.id || el.closest("[data-testid]")?.getAttribute("data-testid") || "unnamed"}`;

/** Each kind of choice: where it is, and what counts as an option in it.
 * @type {{ kind: string, at: string, options: (el: Element) => Element[] }[]} */
const KINDS = [
  { kind: "tabs", at: "[role=tablist]", options: (el) => [...el.querySelectorAll("[role=tab]")] },
  { kind: "radiogroup", at: "[role=radiogroup]", options: (el) => [...el.querySelectorAll("[role=radio], input[type=radio]")] },
  { kind: "chips", at: "[role=toolbar], [data-testid=product-group-chips]", options: (el) => [...el.querySelectorAll("button")] },
  { kind: "select", at: "select", options: (el) => [...el.querySelectorAll("option")].filter((o) => o.value !== "") },
  { kind: "radios", at: "fieldset", options: (el) => [...el.querySelectorAll("input[type=radio]")] },
];

/**
 * Every control with one option or none, as «kind: name». A fieldset can hold
 * other fields, so it counts only with a radio in it.
 * @param {ParentNode} [root] the whole document by default: sheets are portalled
 * @returns {string[]}
 */
export function loneChoices(root = document.body) {
  return KINDS.flatMap(({ kind, at, options }) =>
    [...root.querySelectorAll(at)]
      .filter((el) => {
        const n = options(el).length;
        return kind === "radios" ? n === 1 : n < 2;
      })
      .map((el) => named(el, kind)),
  );
}

/** How many elements on the screen match. @param {string} selector */
export const all = (selector) => document.querySelectorAll(selector).length;
