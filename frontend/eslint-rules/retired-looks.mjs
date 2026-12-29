/**
 * Module:   retired-looks (`design-system/no-retired-look`, local ESLint plugin)
 * Purpose:  A look or a part that is being replaced is written in RETIRED with
 *           what takes its place, so nobody uses it again while the old screens
 *           move over. After Atlassian's «Intent to deprecate» phase
 *           (atlassian.design/release-phases) and its `no-deprecated-apis` rule.
 *           Sapir 27/12/2026, MEH-4467.
 * To retire: add an entry, then freeze the uses that exist today:
 *           `node scripts/checks/eslint-ratchet.mjs --update-baseline --allow-increase`.
 *           At 0 uses, delete the old look and its entry.
 * Does NOT: see a prop that is spread, or a value held in a variable.
 * Related:  shared-look.mjs, design-system.mjs.
 */

/**
 * `part`: the tag. `prop` alone: any use of the prop. `value`: that value only.
 * None of the two: the whole part. `use`: what to write instead.
 * @type {{ part: string, prop?: string, value?: string, use: string }[]}
 */
export const RETIRED = [];

/** Values a prop can take, as far as the line itself says. */
function values(node) {
  if (!node) return [];
  if (node.type === "JSXExpressionContainer") return values(node.expression);
  if (node.type === "ConditionalExpression") return [...values(node.consequent), ...values(node.alternate)];
  if (node.type === "LogicalExpression") return [...values(node.left), ...values(node.right)];
  return node.type === "Literal" ? [String(node.value)] : [];
}

/** @param {typeof RETIRED} list */
export function retiredRule(list) {
  return {
    meta: {
      type: "suggestion",
      docs: { description: "A look or a part on its way out" },
      schema: [],
      messages: { retired: "{{what}} is on its way out. Use {{use}}." },
    },
    create(context) {
      return {
        JSXOpeningElement(node) {
          const tag = node.name.type === "JSXIdentifier" ? node.name.name : null;
          for (const { part, prop, value, use } of list) {
            if (part !== tag) continue;
            const given = prop && node.attributes.find((a) => a.type === "JSXAttribute" && a.name?.name === prop);
            if (prop && !given) continue;
            if (value !== undefined && !values(given.value).includes(value)) continue;
            const inTag = [prop, value === undefined ? "" : `="${value}"`].join("");
            context.report({ node, messageId: "retired", data: { what: `<${part}${inTag && ` ${inTag}`}>`, use } });
          }
        },
      };
    },
  };
}
