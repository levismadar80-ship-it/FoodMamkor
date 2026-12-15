# Discovery pages: the checklist

For every page a visitor browses to find a business: the home page, `/map`,
`/producers` and its category, region, diet and holiday pages, a business page,
`/events`, `/experiences`, `/rescue`, `/group-buys` and their detail pages.
Written 15/12/2026, after the home page showed its search twice and no review
caught it (Sapir approved this setup the same day).

Each line says where it comes from and who checks it: **script** (measured by
`scripts/qa/discovery-sweep.mjs`, no model) or **eyes** (the reviewer reads the
screenshot). The script's lines are the measured half; an empty report does not
mean the page is right.

## How it runs

1. **Script, every page, no model.** `node scripts/qa/discovery-sweep.mjs
   --base <preview or staging>` opens every route of the `docs/FEATURES.md`
   table at 390×844 and 1280×800, takes a full-page screenshot and runs
   `screenChecks` (`frontend/e2e/_screen-checks.mjs`). `--role owner|consumer|admin`
   sweeps the signed-in pages with the demo accounts; `--changed` only the page
   files the branch changed; `--only /a,/b` named routes. It writes
   `flagged.md` (screens with a finding, with their PNGs), `report.json` and
   `sweep-list.txt`, and prints the coverage line of
   `scripts/qa/sweep-coverage.mjs`. Self-tests:
   `node --test scripts/qa/discovery-sweep.test.mjs` and
   `frontend/e2e/flows/00-screen-checks-selftest.spec.ts`.
2. **Reviewer, Sonnet, only what needs eyes.** A fresh subagent started with
   `model: "sonnet"` that did not write the change reads the screenshots listed
   in `flagged.md` plus both screenshots of every page the PR changed, the whole
   screen and not only the changed part, against the «eyes» lines below. It does
   not open pages the script passed and the PR did not touch.
3. **Edge cases, every change.** The `edge-case-sweep` skill on the diff
   (0 / 1 / many × open / closed, long names, Back), before the PR is reported.

Screenshots stay out of the repo (`qa-artifacts/` is ignored; testing.md
«QA screenshots live outside the repo»).

## The checklist

### Duplicates

- **One search per screen.** Two visible search fields is a finding. *script*
  (`Search shown twice`). Source: Nielsen #8 (minimalist design); the 15/12 home
  page.
- **One label, one control.** The same words on two or three controls in the
  page body (not on every card of a list). *script* (`Same label on two
  controls`, WARN: read it, some are a sticky copy on purpose).
- **One heading, once.** The same heading twice in the body. *script*.
- **The same thing in other words.** Two blocks that do one job («חיפוש» and
  «מה מחפשים?»), a filter shown as chips and again in a sheet on the same
  screen. *eyes* — no script can tell two wordings mean the same.

### States (CLAUDE.md, the 5-state rule)

- **Every list and filter at 0 / 1 / many, each reveal open and closed.**
  The empty list says what to do next (Nielsen #9; Baymard: a filter that
  returns nothing offers to clear it). *eyes*, on a seed that has each count.
- **Applied filters are shown and removable in one tap**, with the result
  count. Source: Baymard, product list and filtering. *eyes*.
- **Loading and error states** have their own look; nothing jumps when the
  data arrives (CLS ≤ 0.1, web.dev). *script* (`Layout shift`, `Still
  loading`); the error state *eyes*.

### Words that run long

- **A long city or business name** (e.g. «קיבוץ גבעת חיים מאוחד», a 40-letter
  business name) wraps or truncates on purpose, never pushes the layout
  sideways. *script* (`Horizontal overflow`, `Clipped by overflow:hidden`) when
  the seed has one; otherwise *eyes* with a long name seeded.

### Reading and reaching

- **Text at 200%** (WCAG 1.4.4) and **320px width** (WCAG 1.4.10 reflow): no
  loss of content, no sideways scroll. *eyes* for 200%; the 390 run covers
  reflow by *script*.
- **Tap targets** 44px on a phone, 32px from 768px up (docs/DESIGN.md; Apple
  HIG 44pt, Material 3 48dp, WCAG 2.2 2.5.8 is the 24px floor). *script*.
- **Keyboard and screen reader**: every control reachable by Tab in reading
  order, focus visible and not hidden under the sticky header (WCAG 2.2
  2.4.11), names in Hebrew. *script* for axe (`axe <rule>`); Tab order *eyes*
  on the changed page.
- **Images** load and have alt. *script*.

### The first screen

- **The first screen says what the page is and offers one next step.** The
  script prints how many controls are in it (`firstScreenControls`) and flags
  zero; whether the main action stands out is *eyes* (Nielsen #6, recognition
  over recall; Material 3 one primary action per screen).
- **On a computer, the page's main action is not left low beside an empty
  column.** *script* (WARN, `placementChecks` in `_screen-checks.mjs`, 16/12):
  at 1024 and up, a main action (the contact card, the on-site order button,
  the AI-assistant entry, a sign-up or join button, found by test id or by its
  words) whose top is below the first screen while the column beside it ends
  inside the first screen with 120px or more of nothing under it. Every main
  action's y and the column's end are in `report.json` (`keyActions`). Run
  the sweep with `--widths 390,1280,1024` to read the narrow-computer layout
  too. Why: on 15/12 the business page's assistant sat 1.6 screens down while
  the side column was empty from y≈560, and spec 69 compares which controls
  appear, not where. NN/g: the first screen gets 57% of viewing time, the
  second 17%; Airbnb's listing page and Booking's hotel page keep the
  booking box in the side column on a computer, sticky.

## What runs elsewhere, and is not repeated here

- **jsx-a11y**, the whole recommended set, on every PR:
  `frontend/eslint.config.mjs` (MEH-3829), held by `npm run lint:ratchet`.
- **Lighthouse CI** (accessibility, SEO, CLS and byte budgets) after each
  production deploy on five pages: `scripts/checks/lighthouserc.cjs`
  (MEH-2749), run by `.github/workflows/post-deploy-checks.yml`.
- **CLS on every E2E page load**: the load guard of
  `frontend/e2e/flows/_load-guard.ts` (MEH-3809).
- **Real-user CLS per route**: Sentry.
- **Pixel diffs of key pages**: `frontend/e2e/visual/` (VRT).
