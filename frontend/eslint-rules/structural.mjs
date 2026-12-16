/**
 * Module:   structural (local ESLint plugin)
 * Purpose:  Rules that used to be greps over source text, ported to the AST so
 *           they read the code's shape and not its spelling: a template split
 *           across lines, a rename or a comment no longer changes the answer
 *           (MEH-3531, Sapir 16/12: «במקום להיות תלוי בשמות משתנים»).
 * Does NOT: block by itself. Every rule is "warn" and
 *           scripts/checks/eslint-ratchet.mjs gates the `structural/` total,
 *           which is 0 and may only go down.
 *           Does NOT follow a value through a variable (`const s = p.slug;
 *           \`/producer/${s}\``) or a spread of an identifier (`{...pose}`).
 * Related:  lib/producer-path.js (the one owner of a business link);
 *           components/FadeInSection.jsx (the entry reveal on kept pages).
 * History:  MEH-3531 (creation; replaces the regex half of
 *           __tests__/ProducerPathGuard.test.js and
 *           scripts/checks/kept-page-motion-guard.sh).
 */

/** True when the subtree names `slug` (an identifier or a `.slug` / `["slug"]` member). */
function mentionsSlug(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "Identifier" && node.name === "slug") return true;
  if (node.type === "Literal" && node.value === "slug") return true;
  for (const key of Object.keys(node)) {
    if (key === "parent" || key === "loc" || key === "range") continue;
    const v = node[key];
    if (Array.isArray(v) ? v.some(mentionsSlug) : v && typeof v.type === "string" && mentionsSlug(v)) return true;
  }
  return false;
}

/** A template literal whose text starts with `prefix` and that has an expression. */
function templateFrom(node, prefix) {
  return node && node.type === "TemplateLiteral" && node.expressions.length > 0 && node.quasis[0].value.cooked.startsWith(prefix);
}

const producerPathOwner = {
  meta: {
    type: "problem",
    docs: { description: "Build a business link with producerPath(), never by hand" },
    schema: [],
    messages: {
      slugUnderProducer:
        "/producer/[id] takes a UUID only; a slug there opens «בית העסק הזה לא נמצא». Use producerPath() from @/lib/producer-path.",
      handCopiedRule:
        "This is producerPath()'s slug-or-id rule copied by hand (MEH-3707). Call producerPath() from @/lib/producer-path instead.",
    },
  },
  create(context) {
    const filename = (context.filename ?? context.getFilename()).replace(/\\/g, "/");
    if (filename.endsWith("lib/producer-path.js")) return {};
    return {
      TemplateLiteral(node) {
        if (templateFrom(node, "/producer/") && node.expressions.some(mentionsSlug)) {
          context.report({ node, messageId: "slugUnderProducer" });
        }
      },
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        const left = node.left;
        const prefix =
          (left.type === "Literal" && typeof left.value === "string" && left.value) ||
          (left.type === "TemplateLiteral" && left.expressions.length === 0 && left.quasis[0].value.cooked) ||
          "";
        if (prefix.endsWith("/producer/") && mentionsSlug(node.right)) {
          context.report({ node, messageId: "slugUnderProducer" });
        }
      },
      ConditionalExpression(node) {
        const isSlugPath = (n) => n && n.type === "TemplateLiteral" && n.quasis[0].value.cooked === "/" && n.expressions.some(mentionsSlug);
        const { consequent: a, alternate: b } = node;
        if ((isSlugPath(a) && templateFrom(b, "/producer/")) || (isSlugPath(b) && templateFrom(a, "/producer/"))) {
          context.report({ node, messageId: "handCopiedRule" });
        }
      },
    };
  },
};

const MOTION_SOURCES = new Set(["framer-motion", "motion/react", "motion/react-client"]);
const POSE_PROPS = new Set(["initial", "whileInView"]);

/** `initial={false}` has no pose to go back to; everything else does. */
function isPose(name, value) {
  if (name === "whileInView") return true;
  if (!value) return false; // a bare `initial` is `true`: no pose object
  if (value.type === "Literal") return true; // initial="hidden"
  const e = value.type === "JSXExpressionContainer" ? value.expression : null;
  return Boolean(e && !(e.type === "Literal" && e.value === false) && e.type !== "JSXEmptyExpression");
}

const keptPageMotion = {
  meta: {
    type: "problem",
    docs: { description: "No framer-motion hidden start pose on a page that is kept alive on Back" },
    schema: [],
    messages: {
      pose:
        "framer-motion puts this element back in its `{{prop}}` pose every time a kept page is shown again (Back, MEH-3987), so it blinks and slides in again. Use components/FadeInSection.jsx, or `initial={false}`.",
    },
  },
  create(context) {
    let usesMotion = false;
    const found = [];
    return {
      ImportDeclaration(node) {
        if (MOTION_SOURCES.has(node.source.value)) usesMotion = true;
      },
      JSXAttribute(node) {
        const name = node.name && node.name.type === "JSXIdentifier" ? node.name.name : null;
        if (POSE_PROPS.has(name) && isPose(name, node.value)) found.push({ node, prop: name });
      },
      JSXSpreadAttribute(node) {
        if (node.argument.type !== "ObjectExpression") return;
        for (const p of node.argument.properties) {
          const key = p.type === "Property" && (p.key.name || p.key.value);
          if (POSE_PROPS.has(key) && !(key === "initial" && p.value.type === "Literal" && p.value.value === false)) {
            found.push({ node: p, prop: key });
          }
        }
      },
      "Program:exit"() {
        if (!usesMotion) return;
        for (const { node, prop } of found) context.report({ node, messageId: "pose", data: { prop } });
      },
    };
  },
};

export default {
  meta: { name: "structural" },
  rules: { "producer-path-owner": producerPathOwner, "kept-page-motion": keptPageMotion },
};
