// ESLint config used ONLY by scripts/checks/e2e-playwright-lint-ratchet.mjs
// (MEH-4707, Sapir 17/12: «best practice של playwright»).
//
// Playwright's best-practices guide says to lint the tests with
// eslint-plugin-playwright (playwright.dev/docs/best-practices «Lint your
// tests»). This runs that plugin's own `flat/recommended` rule set on every
// file under e2e/. The main config ignores e2e/** globally, so it lives here,
// run with --no-config-lookup.
//
// Left out, each because another owner holds it:
//   no-skipped-test, no-conditional-expect, no-conditional-in-test
//     → e2e-self-skip-ratchet.mjs (self-skip.eslint.config.mjs)
//   no-networkidle → the networkidle ban (testing-specs.md, MEH-215)
//   no-empty-pattern (core ESLint) → `async ({}, testInfo)` is how Playwright's
//     own docs write a test that needs testInfo and no fixture.
import playwright from "eslint-plugin-playwright";
import tsParser from "@typescript-eslint/parser";
import e2eSticky from "../eslint-rules/e2e-sticky.mjs";

export const OWNED_ELSEWHERE = new Set([
  "playwright/no-skipped-test",
  "playwright/no-conditional-expect",
  "playwright/no-conditional-in-test",
  "playwright/no-networkidle",
  "no-empty-pattern",
]);

const recommended = playwright.configs["flat/recommended"];
// House rules on top of the plugin's set (eslint-rules/e2e-sticky.mjs):
//   e2e-sticky/visible-before-click → a click on a sticky/fixed control waits
//     for it with a web-first visibility assertion first (MEH-3880, PR #6576).
//   e2e-sticky/no-bare-wheel → scrollPage() instead of mouse.wheel, which
//     throws in mobile WebKit (MEH-4781).
export const HOUSE_RULES = ["e2e-sticky/visible-before-click", "e2e-sticky/no-bare-wheel"];
export const GATED_RULES = [...Object.keys(recommended.rules).filter((rule) => !OWNED_ELSEWHERE.has(rule)), ...HOUSE_RULES];

export default [
  {
    files: ["e2e/**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"],
    languageOptions: { parser: tsParser, ecmaVersion: "latest", sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    plugins: { playwright, "e2e-sticky": e2eSticky },
    settings: recommended.settings || {},
    rules: Object.fromEntries(
      GATED_RULES.map((rule) => {
        // A test that asserts through a helper (expectSeen, assertNoConsoleErrors…)
        // has an expect; the house naming makes that visible to the rule.
        // openSettled (screenshots.spec.ts) soft-asserts the page status.
        if (rule === "playwright/expect-expect") {
          return [rule, ["warn", { assertFunctionPatterns: ["^expect", "^assert", "^measureStrip$", "^toggles$", "^noHorizontalOverflow$", "^openSettled$"] }]];
        }
        if (HOUSE_RULES.includes(rule)) return [rule, "warn"];
        const setting = recommended.rules[rule];
        return [rule, Array.isArray(setting) ? ["warn", ...setting.slice(1)] : "warn"];
      }),
    ),
  },
];
