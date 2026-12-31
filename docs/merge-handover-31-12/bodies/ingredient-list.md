# Price calculator (MEH-4124): handover, 31/12/2026

Branch: `feature/meh-4124-ingredient-list` (tip 6a0bb45), staging merged in on 31/12 09:45, no PR yet. One PR is enough.
Ready to open once fewer than 30 PRs are open. `Refs MEH-4124`, not `Closes`.

## What is in it
1. Price by ingredients; numbers kept in the browser (`mehamakor.pricing_sheet`, deleted on sign-out); check of today's price.
2. Privacy page: `storage_14`, a sentence in `storage_outro`, and the page date.
3. `EnPageDirection.test.jsx`: the ESLint config is read before the timed test.

No migration, no backend change, no new environment variable.
Sapir approved the design, all the wording and both privacy sentences (word for word). Nothing waits for her.

## Before opening the PR
- Merge `origin/staging`; `frontend/lib/page-dates.json` needs `node scripts/page-dates.mjs --write` again if the privacy page changed there too.
- `## Real data` needs three businesses; two were tried, one is missing.
- Rule-5a review: not done. Privacy is touched, so it is owed.
- CHANGELOG and HANDOFF go in a separate docs-only PR.
- Take ideas only from the outside calculator Sapir showed: never name it or its owner in the PR or a commit.
- `Skills:` that were really run: hebrew-content-writer, clarify, distill, simplify, screenshot-review, hebrew-i18n, business-type-check, israeli-accessibility-compliance, israeli-privacy-shield. A new thread's gate knows only what that thread ran.
- Phone pictures: `phone-screens-2026-12-30.png` in this folder. They were taken before the last refactor (no visual change intended).

## Checked
Pricing tests, privacy tests, eslint-ratchet, ts-check-files and the guards passed on the branch. 5,000 random sums against a separate calculation: no mismatch. Keyboard, axe, dark mode, 768 and 1440 were looked at.

## Not checked
- The full vitest suite, and e2e spec 50 (changed in this branch).
- With real business owners: the readings by kinds of people and businesses were simulated.
- Business types T9 and T10. The calculator fits T3-T5, partly T1, T2, T6, and not T7, T8.
- Known and small: at 200% text on a 320px screen the short summary on a closed step is cut.

## After the merge, on staging
- Type numbers, reload: they are still there. Sign out: they are gone.
- "Tell in words" fills the fields (needs the real AI answer; only a stub was used here).
- /privacy in Hebrew and English shows the two new sentences.
## After the release
- The same reload and sign-out check, on a real iPhone.
