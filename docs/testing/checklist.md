# Checklist for a good test

One list for every test in the repo: server (`tests/`), screens
(`frontend/__tests__/`), browser (`frontend/e2e/`). Written 31/12/2026 after a
week in which many red runs were faults of the test, not of the site (MEH-4467).
The full rules are in [testing-specs.md](../../.claude/rules/testing-specs.md);
here each one is a question with the check that holds it. The author and the
rule-5a reviewer answer them for every new or changed test.

## Does it check anything?

| # | Question | Held by |
|---|---|---|
| 1 | Was it seen failing? Break the code it guards, see red, restore, see green | PR line; `mutation-guard.sh` on the money and permissions files; reviewer |
| 2 | Does it assert something, and can that assert fail? | `test-honesty-guard.sh`; `expect.requireAssertions` |
| 3 | Does it name the one answer expected, not «200 or 422»? | `test-honesty-guard.sh` (`mixed-status`) |
| 4 | When it says something is absent, does it also show the page rendered? | reviewer |
| 5 | If the thing it looks for were missing, would it fail and not skip? | `e2e-self-skip-ratchet.mjs` |
| 6 | Does it run the code, and not read it as text? | reviewer |
| 7 | Do its made-up answers match what the server really sends? | reviewer |

## Does it give the same answer every time?

| # | Question | Held by |
|---|---|---|
| 8 | Would it pass at 00:10 in Israel, at 23:50, on Friday, on the last day of a month? | `test-clock-guard.sh`, `real-clock-test-guard.sh`, `e2e-order-day-guard.sh` |
| 9 | Are its dates read inside the test, not when the file loads? | `test-honesty-guard.sh` (`clock-at-import`) |
| 10 | Does it pick its business by what it needs, not «the first one»? The order of the list is random in every CI run | reviewer |
| 11 | Does it make its own rows, so that another test running beside it changes nothing? | `e2e-seeded-id-guard.sh` (ids); reviewer |
| 12 | Does it wait for the result, and never for a number of milliseconds? | `e2e-playwright-lint-ratchet.mjs`, `prose-rules-guard.sh` |
| 13 | Does it look at what was sent only after a screen that only the answer can bring? | reviewer |
| 14 | Would it pass on a machine three times slower? No «within N ms»; a limit per minute is not counted against the real minute | `e2e-burn-in`; reviewer |
| 17 | Does the first tap on a page wait until React runs the button (`hydrated()` in `e2e/flows/_hydrated.ts`)? Before that a tap does nothing, and no wait after it helps | `e2e-burn-in`; reviewer |
| 18 | Does it find things as a person does: by role, label or words, a test id only for a part that has none, and does it press the button instead of sending the form? A sent form skips the required fields. In a new screen test, press and type with `@testing-library/user-event`, which fires what a real press and real typing fire | `helpers/press-by-name.js` (a press on a control that is hidden or has no name fails the test); `testing-library/no-node-access`, `no-container` (ESLint ratchet); reviewer |

## Is it worth keeping?

| # | Question | Held by |
|---|---|---|
| 15 | No existing file covers this code, and the failure can come back | `reuse-line-guard.sh` (`New tests:`) |
| 16 | A test that failed once and passed on retry is fixed at its root the same day, never given a retry, a longer wait or a skip | `core.md` 5 |

## Where the list comes from

- The faults of this repo: 41 commits of 24-31/12/2026 that fixed only a test.
  By their messages, the main causes were a business taken by its place in the
  list (about 10), not waiting for the effect (about 6), and a limit or a slow
  machine (about 6).
- Anthropic, [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices):
  a failing test first, evidence instead of «tests pass», a reviewer who did
  not write the code.
- Testing Library, [Priority](https://github.com/testing-library/testing-library-docs/blob/main/docs/queries/about.mdx):
  role first, a test id last, never a class or an element's place.
- Playwright's best practices, as `eslint-plugin-playwright` checks them.
