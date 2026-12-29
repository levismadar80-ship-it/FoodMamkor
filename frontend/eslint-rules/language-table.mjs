/**
 * language-table: the site's languages are one table, i18n/languages.js. Code
 * that asks «is it English?» gives a third language the wrong answer without
 * an error; until 27/12/2026 there were 44 such places in 36 files.
 *
 * Reports a comparison with "he" or "en" (`locale === "en"`), and a path or a
 * regular expression that spells the "/en" or "/he" prefix.
 *
 * What it cannot see: a map with only `he` and `en` keys, a comparison
 * through a variable, `["he", "en"].includes(locale)`, and `new RegExp("^/en")`.
 */
const CODES = new Set(["he", "en"]);
const isCode = (n) => n?.type === "Literal" && CODES.has(n.value);
const PREFIX = /^\/(he|en)(?=\/|\?|#|$)/;
// An inline script is a string: the same pattern, written inside it.
const INLINE_REGEX = /\^\\\/(?:\(|\(\?:)?(?:he|en)(?![a-z])/;
const PREFIX_REGEX = /\/(?:\(|\(\?:)?(?:he|en)(?![a-z])/;

export default {
  rules: {
    "no-two-languages": {
      meta: {
        type: "problem",
        docs: { description: "Code asks i18n/languages.js about a language and never names one" },
        schema: [],
        messages: {
          compare: "A third language falls on the wrong side of this. Ask i18n/languages.js: languageOf(locale), or isDefaultLocale(locale).",
          prefix: "This knows only two languages' addresses. Use localePrefix(locale) or splitLocale(path) from i18n/languages.js.",
        },
      },
      create(context) {
        return {
          BinaryExpression(node) {
            if (/^[!=]==?$/.test(node.operator) && (isCode(node.left) || isCode(node.right))) context.report({ node, messageId: "compare" });
          },
          Literal(node) {
            const spelled = node.regex ? PREFIX_REGEX.test(node.regex.pattern.replaceAll("\\/", "/")) : typeof node.value === "string" && PREFIX.test(node.value);
            if (spelled) context.report({ node, messageId: "prefix" });
          },
          SwitchCase(node) {
            if (isCode(node.test)) context.report({ node, messageId: "compare" });
          },
          TemplateLiteral(node) {
            const texts = node.quasis.map((part) => part.value.cooked ?? "");
            if (texts.some((text) => PREFIX.test(text) || INLINE_REGEX.test(text))) context.report({ node, messageId: "prefix" });
          },
        };
      },
    },
  },
};
