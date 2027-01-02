# Accessibility (a11y) — מהמקור

Distilled accessibility rules for the מהמקור frontend (Next.js, RTL Hebrew) +
how to run the axe regression net. RTL-first.

Target: **WCAG 2.2 AA**. The legal floor is ת״י 5568 at level AA, whose 2023
edition is based on WCAG 2.0. What each criterion asks, what was found and what
nobody has checked yet: [`docs/audits/2026-12-wcag22-si5568.md`](./audits/2026-12-wcag22-si5568.md).

First full audit: [`docs/audits/2026-06-13-a11y.md`](./audits/2026-06-13-a11y.md)
(MEH-230). That file is the evidence log (file:line per finding); this file is
the standing ruleset.

---

## The rules (keep these green)

### 1. Icon-only controls need an accessible name
Any `<button>`/clickable whose only visible child is an icon (Phosphor, SVG,
emoji glyph) MUST have `aria-label` (or `aria-labelledby`). The icon itself
gets `aria-hidden="true"`. Pattern in repo: search/menu/close/carousel/share
buttons all do this.

### 2. Images: `alt` always present
Meaningful images: `alt={descriptive}`. Decorative images: `alt=""`
(explicit empty — never omit the attribute). Avatar-in-button → `alt=""`
because the button carries the name. An initial *letter* in such a button is
still text to axe (`label-content-name-mismatch` counts `aria-hidden` text
nodes too), so it uses `<Avatar decorative>`, which draws the letter by CSS
(MEH-3539).

### 3. No `onClick` on non-interactive elements
Use `<button>` / `<a>`. If you must put a handler on a `div`/`span`, it needs
`role="button"` + `tabIndex={0}` + a matching `onKeyDown` (Enter/Space). The
repo prefers real `<button>` everywhere — keep it that way.

### 4. Every input has an accessible name
A `<label htmlFor>` (or wrapping `<label>`, or `sr-only` label), `aria-label`,
or `aria-labelledby`. **Placeholder is NOT a label.** sr-only labels are the
house pattern for search/chat inputs (`Footer.jsx:177`, `ChatWidget.jsx:280`).

### 5. Contrast ≥ 4.5:1 (normal text), ≥ 3:1 (large text ≥24px / ≥18.66px bold)
Compute against the token, not a guess. Tokens live in
`frontend/tailwind.tokens.json`. **Known sub-4.5 decoratives** (do not
introduce new uses as body text): `text-accent` (#8b6914, 4.48:1 on bg),
`text-honey` (#c8821e), `green-300` text/white-on-`green-300`. Safe for body
text: `text`, `muted`, `fg-muted`, `primary`, white-on-`primary`/`green-700`,
`gold-on-dark`-on-`green-900`.

### 6. Never remove focus without replacing it
`outline-none` / `focus:outline-none` / `ring-0` is only allowed when the SAME
element provides a visible replacement — use the repo's `focus-ring` utility or
`focus-visible:ring-2 focus-visible:ring-primary/40`. A `border-color`-only
change is NOT a sufficient focus indicator. (WCAG 2.4.7 / 2.4.11.)

### 6b. A move to another page moves the focus too
After a link or a `router.push` to another page, `lib/focus-new-page.js` puts
the focus on `#main-content` (no scroll, no ring), so Tab and the screen reader
start at the new page and not on the header link that was pressed; a link to a
section (`/about#faq`) starts them at the section. Back moves nothing. A field
in use, tabs that share a layout and an open dialog keep their focus, and so
does a field the page focuses itself when it mounts. (MEH-4467, WCAG 2.4.3.)

### 7. Modals: dialog + ESC + focus-trap, all three
A blocking modal needs `role="dialog"` + `aria-modal="true"` + an Escape
handler + focus containment (trap on open, return focus on close). Canonical
implementations: `LocationModal`, `LoginPromptModal`, `AccountSheet`,
`Lightbox`. A non-blocking overlay may use `aria-modal="false"` but then should
NOT trap focus — pick one mode, don't half-implement.

What "containment" means here (MEH-3271): Tab and Shift+Tab wrap at the
panel's edges **and** a Tab that starts with focus outside the panel (a click
on the scrim, a focused control that was removed) lands back inside it; focus
returns to the trigger on every way of closing, unmounting included
(`hooks/useDialogFocus.js`, `lib/use-focus-return.js`). The trigger is what was
pressed (`lib/opener.js`), never `document.activeElement`: Safari gives a tapped
button no focus (MEH-4467, held by `DialogContractGuard`). A tooltip closes on
Escape without closing the dialog it sits in (WCAG 1.4.13).

Every sheet and modal has a **visible ✕** (MEH-3271, Sapir 18/11): a drag
handle, a scrim tap and Escape are not discoverable, and WCAG 2.2 2.5.7 wants a
non-drag way out. 44px, at the reading end (`end-*`), with the title padded to
clear it (rtl.md MEH-2038). FilterSheet, AccountSheet and LocationModal carry
their own; `ui/Popover` shows one on its phone sheet when the caller passes
`closeLabel` (`common.aria.close`).

### 8. RTL reading order — logical props by default
Use logical Tailwind utilities: `ms-/me-/ps-/pe-/start-/end-/text-start/
text-end`. Physical props (`ml-/mr-/left-/right-/pl-/pr-`) are only for the
**documented exceptions** in [`.claude/rules/rtl.md`](../.claude/rules/rtl.md)
— LTR content (phone numbers, latin text, password-eye toggles inside
`dir="ltr"`), map overlays pinned to physical screen corners, and the
horizontal-center idiom `left-1/2 -translate-x-1/2`. **Those exceptions stay.**
When you use a physical prop for one of these reasons, add a `// rtl-ok: <why>`
comment so the next audit doesn't re-flag it. Never reorder meaningful content
visually (`flex-row-reverse`, `order-`) without matching DOM order — it breaks
VoiceOver/TalkBack.

---

## How to run the axe regression net

The net lives at `frontend/e2e/flows/12-axe-a11y.spec.ts` and asserts **zero
`critical` / `serious`** axe violations (WCAG 2a/2aa/21a/21aa/22aa tags) on every
page of the site it can open. `moderate`/`minor` violations are logged to the
console (for triage) but do NOT fail the run.

**The list of pages is `frontend/e2e/axe-routes.ts`** (since 23/12/2026,
MEH-4467): `SCANNED`, per role (guest, business owner, customer, admin);
`EXAMPLE_PAGES`, the pages that open only from a personal link, with a row a run
makes or with the rescue flag on, opened by the nightly job "Every form" after
`backend/scripts/example_links.py` made their addresses; `REDIRECTS`, checked for
where they land; and `NOT_SCANNED`, for a page no built site opens.
`frontend/__tests__/AxeRouteCoverage.test.js`
fails a PR that adds a page and names it in none, so **a new page = a line in
that file**. Until then the list was typed into the spec and held about 30 of 153
pages; scanning the rest found real faults: a link and a button inside a
`<summary>` in two guides, a dark text on the green upload button in the owner's
reviews, a tab with no panel in `/admin/social-posts`, and day buttons whose name
left out the letters on them.

Each test (the six pages of `OWN_TEST` wait in their own way) fails when the page
does not answer 200, is still loading after 20 seconds, or lands on another address, so
a removed page or a bounced sign-in cannot pass by scanning a different page.
Signed-in pages (MEH-3539) use the storageState from `frontend/e2e/global-setup.ts`
and must carry a JWT in `localStorage`. A role's block is skipped only when
`frontend/e2e/.auth/<role>.json` is missing **and** its `DEMO_OWNER_PASSWORD` /
`DEMO_ADMIN_PASSWORD` / `DEMO_CONSUMER_PASSWORD` is unset; with the password set
and no fixture it fails.

**One exception.** On the pages marked `pinsMayOverlap`, two map pins of one
business that sit close together do not fail `target-size`: WCAG 2.5.8 excepts
map pins, whose place is the information
([Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), "Essential").

The first attempt (#4989) was reverted (#5002): on staging data `/admin/producers` has a second page, so "→ הקודם" rendered with `aria-label="עמוד קודם"` and axe flagged `label-content-name-mismatch` (serious, WCAG 2.5.3). The local backend has one page, so the scan passed there. `Pagination.jsx` prev/next now carry no `aria-label` and are named by their visible text (MEH-3549); `Pagination.test.jsx` checks the name on page 3 of 10. Icon-only buttons (`Lightbox.jsx` arrows, `aria-hidden` glyph) have no visible text, so 2.5.3 does not apply to them.

### Local (against a local dev server)

```bash
cd frontend
npm install                      # first time — installs @axe-core/playwright
npx playwright install chromium  # first time — browser binary
npm run dev                      # terminal 1: starts localhost:3000

# terminal 2:
TEST_URL=http://localhost:3000 npx playwright test e2e/flows/12-axe-a11y.spec.ts
```

`baseURL` defaults to `http://localhost:3000` (see `playwright.config.ts`), so
`TEST_URL` is optional locally. Use `--project=desktop` or `--project=mobile`
to scope to one viewport.

### CI (Vercel preview)

The spec runs in `.github/workflows/e2e.yml` on the `deployment_status`
trigger, same as the other flows, with `TEST_URL` set to the Vercel preview and
Vercel's bypass cookie, which `global-setup.ts` writes to `e2e/.auth/bypass.json`
for the config (MEH-3629). No extra wiring
needed — a new `NN-*.spec.ts` under `e2e/flows/` is auto-discovered by
`testMatch` in `playwright.config.ts`.

> Note: `Playwright E2E (Vercel preview)` is **not** a required merge check (see
> [`.claude/rules/testing.md`](../.claude/rules/testing.md)). The axe net runs
> post-preview; treat a red axe run as a real a11y regression to fix, not a
> merge blocker by policy.

### What the gate ignores today (`GATE_IGNORE_RULES`)

Nothing, since 20/12/2026 (Sapir: Israeli standard 5568, WCAG AA 4.5:1).
`GATE_IGNORE_RULES` is empty, so `color-contrast` gates every route in the net.
Before that the set held only `color-contrast`; `link-in-text-block` had left
it with MEH-921 (#1327 underlined every inline prose link), although this page
still listed both. The footer's newsletter placeholder went from 40% to 70%
white on the dark green (about 5.7:1).

The Leaflet markers are scanned too. The `.exclude(".leaflet-marker-icon")` is
gone: each business pin has `role="button"` and an `aria-label` with the
business name (MEH-765, `MapComponent.jsx`), the mini maps set `title`, and a
cluster is named by its visible count.

### Tightening the gate later

Two levers, both in `12-axe-a11y.spec.ts`: (1) remove a rule from
`GATE_IGNORE_RULES` once its backlog (contrast palette + the 19 focus-indicator
removals) is burned down; (2) add `"moderate"` to `GATE_IMPACTS` to gate the
moderate tier. Do either only after the corresponding backlog in the audit doc
is cleared, or the routes will go red.

### Dependency

`@axe-core/playwright` (dev). Pinned to the 4.x line — `axe-core ~4.11`, which
matches the version already resolved transitively in the lockfile. No major
version bumps (peer: `playwright-core >= 1.0.0`, satisfied by the installed
`@playwright/test` 1.60.x).
