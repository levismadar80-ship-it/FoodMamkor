/**
 * Module:   link-line (`design-system/no-line-beside-icon`, local ESLint plugin)
 * Purpose:  A link with an icon beside its words has no line at rest (Sapir
 *           28/12/2026, MEH-4467). The line comes from `linkLook()` or ui/Link,
 *           which drop it by themselves when there is an icon.
 * Does NOT: report words with a line and no icon beside them, a line that comes
 *           only on hover, or an icon that shows only in some states
 *           (`{open && <CaretDown />}`) beside a line in another state.
 *           An icon that opens a sentence with a link in it is not the link's.
 *           Blind to an icon that a component of ours draws inside itself.
 * Related:  components/ui/link-look.js, design-system.mjs, eslint-ratchet.mjs.
 */
const ICONS = /^@phosphor-icons\/|\/components\/icons\/|-icons$/;
const LINE = /(?<![\w:\][-])underline(?![\w-])/;

const LINKS = /Link$|^(?:a|Pressable|Button)$/;

const tag = (el) => (el.openingElement.name.type === "JSXIdentifier" ? el.openingElement.name.name : "");

export const noLineBesideIcon = {
  meta: {
    type: "suggestion",
    docs: { description: "A line under a link that already has an icon" },
    schema: [],
    messages: {
      line: "A link with an icon has no line under it at rest. Take the look from `linkLook()` (components/ui/link-look.js) or use ui/Link, and leave out `underline`.",
    },
  },
  create(context) {
    const icons = new Set(["svg"]);
    const hasLine = (el) => {
      const cls = el.openingElement.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
      return Boolean(cls && LINE.test(context.sourceCode.getText(cls)));
    };
    const isIcon = (n) => n.type === "JSXElement" && icons.has(tag(n));
    // An icon that is a direct child, or one side of a `? :` / `&&` child.
    const holdsIcon = (el) =>
      el.children.some((c) => {
        if (c.type !== "JSXExpressionContainer") return isIcon(c);
        const e = c.expression;
        if (e.type === "ConditionalExpression") return isIcon(e.consequent) || isIcon(e.alternate);
        return e.type === "LogicalExpression" && isIcon(e.right);
      });
    return {
      ImportDeclaration(node) {
        if (ICONS.test(String(node.source.value))) for (const s of node.specifiers) icons.add(s.local.name);
      },
      JSXElement(el) {
        if (!hasLine(el)) return;
        // The words may have the line while the icon stands beside them.
        const beside = el.parent.type === "JSXElement" && LINKS.test(tag(el.parent)) && el.parent.children.some(isIcon);
        if (holdsIcon(el) || beside) context.report({ node: el.openingElement, messageId: "line" });
      },
    };
  },
};
