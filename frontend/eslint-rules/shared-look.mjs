/**
 * Module:   shared-look (two rules of the local `design-system` ESLint plugin)
 * Purpose:  The look of a shared part lives in the part. A screen says where it
 *           stands and how wide it is, never its colour, letters or corners
 *           (Sapir 27/12/2026, MEH-4467: «הרכיב המשותף לא יאפשר לבחור אלא יאלץ»).
 *           `no-look-on-shared`: a look class handed to a part of components/ui.
 *           `no-hand-drawn-button`: a Pressable, an IconButton or a link that
 *           draws its own button (an edge or a fill, on a pill or a circle).
 * Does NOT: block anything by itself; `scripts/checks/eslint-ratchet.mjs` gates
 *           each rule's total, which may only go down.
 * Classes are read through constants, template strings, `a ? b : c`, objects
 * (`TONE[x]`) and arrays of the same file.
 * Blind spots: a class that comes from another file, a prop or a function call
 *           (`buttonLook()` is one on purpose: it is the shared look), a tile or
 *           a row (square corners), a look that `style` or CSS adds, and a
 *           member tag (`<motion.button>`).
 * Related:  design-system.mjs, components/CLAUDE.md «Shared components».
 * History:  MEH-4467 (creation).
 */

/** Parts whose look is theirs alone. The rest (Pressable, IconButton, Link) draw nothing of their own. */
const OWNERS = new Set([
  "Button", "ShowMore", "GoogleButton", "CopyButton", "Input", "Textarea", "Select", "SortSelect", "Checkbox", "Switch",
  "Card", "InlineMessage", "StatePill", "Badge", "Heading", "SectionHeading", "PageTitle", "PillTabs", "PillChoice",
  "ToggleChips", "EmptyState", "DisclosureRow", "FactLine", "StruckPrice", "SourceLink", "Avatar", "ProductThumb", "Timeline",
  "SearchField", "PhoneField", "FieldLabel", "SmallTitle", "TextAction", "RowList", "Divided", "FactList", "StatNumber", "CountDot",
  "ProgressBar", "PhotoCount", "FilePick", "ReadyMessage", "SelectionBar", "ResendCode", "CloseButton", "ArrowLink",
]);
const UNDRAWN = new Set(["Pressable", "IconButton", "Link", "LocaleLink", "ExternalLink", "a", "button"]);

const NOT_A_LOOK = /^text-(?:start|end|center|left|right|justify|balance|pretty|wrap|nowrap|ellipsis|clip)$/;
const LOOK = /^(?:text-|bg-|font-|rounded(?:-|$)|shadow(?:-|$)|border-(?!0$|[xytbse]$|[xytbse]-0$|collapse$|separate$|spacing)|leading-|tracking-)/;
/** `md:hover:!text-sm` → `text-sm`. */
const bare = (cls) => cls.replace(/^(?:[^[\]]*:|\[[^\]]*\]:)*/, "").replace(/^[!-]/, "");
export const isLook = (cls) => LOOK.test(bare(cls)) && !NOT_A_LOOK.test(bare(cls));

/** An edge or a fill, on a pill or a circle. States (`hover:`) do not count. */
export function drawsButton(classes) {
  const has = (re) => classes.some((c) => re.test(c));
  const edge = has(/^!?border$/) || has(/^!?border-(?:primary|border|danger|warning|accent|action)(?:[-/]|$)/) || has(/^!?ring-[12]$/);
  const fill = has(/^!?bg-(?!transparent|center|cover|none|gradient)/);
  return (edge || fill) && has(/^!?rounded-full$/);
}

function attr(node, name) {
  return node.attributes.find((a) => a.type === "JSXAttribute" && a.name?.name === name);
}

/** Every class the expression can end up with, as far as this file tells. */
function classesOf(value, scope, depth = 0) {
  if (!value || depth > 8) return [];
  const next = (n) => classesOf(n, scope, depth + 1);
  switch (value.type) {
    case "Literal": return typeof value.value === "string" ? value.value.split(/\s+/).filter(Boolean) : [];
    case "TemplateLiteral": return [...value.quasis.flatMap((q) => q.value.cooked.split(/\s+/).filter(Boolean)), ...value.expressions.flatMap(next)];
    case "JSXExpressionContainer": return next(value.expression);
    case "ConditionalExpression": return [...next(value.consequent), ...next(value.alternate)];
    case "LogicalExpression": return [...(value.operator === "&&" ? [] : next(value.left)), ...next(value.right)];
    case "BinaryExpression": return value.operator === "+" ? [...next(value.left), ...next(value.right)] : [];
    case "ArrayExpression": return value.elements.flatMap(next);
    case "ObjectExpression": return value.properties.flatMap((p) => next(p.value));
    case "MemberExpression": return next(value.object);
    // `[a, b].filter(Boolean).join(" ")` keeps its classes; `buttonLook("text")` has none of its own.
    case "CallExpression": return value.callee.type === "MemberExpression" ? next(value.callee.object) : [];
    case "Identifier": {
      for (let s = scope; s; s = s.upper) {
        const def = s.set.get(value.name)?.defs[0];
        if (def) return def.type === "Variable" ? next(def.node.init) : [];
      }
      return [];
    }
    default: return [];
  }
}

/** One rule: `judge(tag, classes)` gives the report's data, or null. */
function classRule(description, hand, judge) {
  return {
    meta: { type: "suggestion", docs: { description }, schema: [], messages: { hand } },
    create(context) {
      return {
        JSXOpeningElement(node) {
          const tag = node.name.type === "JSXIdentifier" ? node.name.name : null;
          const cls = tag && attr(node, "className");
          if (!cls) return;
          const data = judge(tag, classesOf(cls.value, context.sourceCode.getScope(node)));
          if (data) context.report({ node, messageId: "hand", data });
        },
      };
    },
  };
}

export const noLookOnShared = classRule(
  "A look (colour, letters, corners, shadow) handed to a shared part",
  "`{{looks}}` changes how <{{tag}}> looks on this screen only. The look lives in components/ui/{{tag}}.jsx: use one of its props, or change it there for the whole site. className is for place and width.",
  (tag, classes) => {
    const looks = OWNERS.has(tag) ? [...new Set(classes.filter(isLook))] : [];
    return looks.length ? { tag, looks: looks.join(" ") } : null;
  },
);

export const noHandDrawnButton = classRule(
  "A button drawn by hand on a part that has no look",
  "<{{tag}}> draws its own button. Use ui/Button (a link: buttonLook()), ui/PillChoice or ui/ToggleChips for a choice, and for an icon add the look to ui/IconButton, not here.",
  (tag, classes) => (UNDRAWN.has(tag) && drawsButton(classes) ? { tag } : null),
);
