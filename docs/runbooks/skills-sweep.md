# Runbook: run the review skills over the whole site

Sapir, 23/12/2026. A PR is checked for what it changed. Nothing checked the site as a whole, and a skill ran only when a thread chose it: of the 371 PRs merged in the 8 days to 23/12, 14 site skills were named on none (`python3 scripts/skills/usage_report.py --days 8`).

Two layers, as large sites do it:

1. **Every PR:** what a machine can measure blocks by itself. That is CI, not this runbook.
2. **Before a big release:** the skills that need judgment run over every page. That is this runbook.

## When to run

- Before a release that adds a new page or flow, or changes something every screen shares (header, bottom bar, cards, dialogs, colours, type).
- Before any release, if the last run was more than a month ago.
- Otherwise skip it, and write in the release PR when the last run was.

Run it on staging, after everything meant for the release has merged and staging CI is green. Record the commit; every finding names it.

## What to run

Each row is one narrow Sonnet pass that writes its findings to its own file. At most three at a time.

| Area | Skills |
|---|---|
| Every route in [FEATURES.md](../FEATURES.md), phone and desktop, signed out / owner / admin (`scripts/qa/discovery-sweep.mjs`, `scripts/qa/sweep-coverage.mjs`) | `screenshot-review`, `web-design-guidelines`, `critique`, `polish` |
| Drift between screens, phone layout, motion | `normalize`, `adapt`, `animate`, `audit` |
| Accessibility, forms, dialogs | `israeli-accessibility-compliance`, `harden` |
| Sign-up, claiming a page, an owner's first days, the order form | `signup-flow-cro`, `onboarding-cro`, `onboard`, `form-cro` |
| Hebrew on every page, guides, FAQ, /join and /about included: can it be shorter, can it be scanned, does the main point come first, are the words plain. Then direction, plurals and a cold read | `hebrew-content-writer`, `clarify`, `hebrew-i18n`, `hebrew-rtl-best-practices` |
| Speed | `vercel-react-best-practices`, `optimize`, `next-performance` (limits: workflow rule 43) |
| Privacy, consumer law, security | `israeli-privacy-shield`, `israeli-ecommerce-compliance`, `security-review` |
| Google and AI answers | `seo-audit`, `schema-markup`, `ai-seo` |
| Whole journeys on staging, for the ten [business types](../business-types.md) | `business-type-check` |

## Rules

- Check states after an action too: a filter open, after a scroll, after Back, with 0, 1 and many items.
- Report a finding only after three matching measurements in a stable state (`screenshot-review`).
- Never write to production.
- Name known, deferred items; do not report them again.

## What comes out

- One ranked list for Sapir: what a visitor feels, where, and the fix. It says what was not covered, such as a real iPhone.
- Fixes in PRs grouped by kind.
- A kind of fault that shows up on more than one screen, and that a machine can measure, gets a blocking check in CI. Look for an existing guard to widen first.
- One line per run in the table below.

## Runs

| Date | Commit | Findings | Blocking checks added |
|---|---|---|---|
| 24–26/12/2026 | 948f267, then staging and a local build | the ranked list and the arrangement report are in the project files (`audits/skills-sweep/`); 33 PRs and 8 train patches. Not read: billing and receipts screens | lint rules `dialog-contract` (back), `reduced-motion-scroll`, `locale-router`, `failed-is-not-missing`, `no-pinned-rtl`, `arrow-follows-page`; tests `EveryLinkIsCounted`, `AiNoticeCoverage`, `NotNewNotSmall`, `CartWord`, `test_meh4467_no_pii_in_logs` |
