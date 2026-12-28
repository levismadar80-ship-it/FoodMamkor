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

**Base list: Vercel's Web Interface Guidelines**
(github.com/vercel-labs/web-interface-guidelines, MIT, checked 15/12/2026).
One public list for interactions, animation, layout, content, forms,
performance and design, written for an agent to audit a page against. Its
layout section asks for deliberate alignment and checks on mobile, laptop and
ultra-wide. The fresh reviewer reads it with the screenshots. This file keeps
only what that list doesn't hold, or what this site decided: phone/desktop
parity, the search on the page axis, nothing twice, the measured checks, and
the states past the first screen. axe-core and Lighthouse cover the part a
machine measures.

## How it runs

1. **Script, every page, no model.** `node scripts/qa/discovery-sweep.mjs
   --base <loopback or canonical deployment>` opens every route of the `docs/FEATURES.md`
   table at four widths (390×844, 768×1024, 1024×768, 1280×800; `--widths`
   picks some), takes a full-page screenshot and runs
   `screenChecks` (`frontend/e2e/_screen-checks.mjs`). `--role owner|consumer|admin`
   sweeps staging signed-in pages with an existing demo account fixture; `--changed` only the page
   files the branch changed; `--only /a,/b` named routes. A page with a current picture in
   the shared set (`scripts/qa/screens.mjs`) is measured but not photographed again at 390 or 1280
   (`--again "<reason>"` does; `--stale` skips it altogether). A page with a finding is
   photographed as it is now, and its earlier picture is only a reference. For a deployed
   address no earlier picture counts unless `--commit` names this checkout's commit. An anonymous sweep of staging code adds its whole
   390 and 1280 pictures to that set (`--commit` names the commit a deployed address runs;
   `--no-save` turns it off). It writes
   `flagged.md` (screens with a finding, with their PNGs), `report.json` and
   `sweep-list.txt`, and prints the coverage line of
   `scripts/qa/sweep-coverage.mjs`. Then, on the same screen, it measures
   the three states below the first screen never shows
   (`frontend/e2e/_discovery-states.mjs`; `--no-states` skips them, and deployed sweeps do not open overlays or follow Back links).
   Last, across the four widths (`frontend/e2e/_responsive-checks.mjs`, one
   `all` row per page): every control label in the header, in main and in
   the opened «סינון» sheet on fixture sweeps, flagged when it shows at one width only, on the
   phone and not on desktop or the reverse, or both on the row and in the
   sheet; and ReDeCheck's five responsive layout failures (Walsh et al.,
   ISSTA 2017): overlap, past the screen edge, past its container, a flex row
   that wraps at some widths only (HIGH when it wraps on a wider screen than
   one where it is a single line, the PR #6632 case; LOW for ordinary reflow
   on a narrower screen), and «small range», a failure at one width only.
   A label on the phone only can be on purpose (no desktop header links,
   Sapir 11/12): the reader decides.
   Between the fixed widths, the widest screen is resized from 320 to 1440
   in 40px steps (layout failures only, `viewport: "band"` row; `--no-band`
   skips it): a failure or an inverted wrap that shows only in a band none of
   the four widths falls in is `[HIGH] [BAND a–b]`.
   A small fixed element (a chat bubble) over the glyphs of text in main is
   flagged too; the overlap check skips fixed elements. A probe that threw
   is `[NOT CHECKED]`, never a clean page. Not seen: overlaps below the
   first screen (no scroll here; `discovery-states` scrolls), two controls
   on the exact same box, a label missing only at 768, and an
   absolutely-placed child that its clipping ancestor does not really clip.
   Self-tests: `node --test scripts/qa/discovery-sweep.test.mjs`,
   `node --test scripts/qa/responsive-checks.test.mjs`,
   `node --test scripts/qa/discovery-states.test.mjs` and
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
  (`Search shown twice`; the header's search button counts as a field). Source:
  Nielsen #8 (minimalist design); the 15/12 home page. **Which one stays** (Sapir
  23/12, the /help page): the search that fits the page. A page with a field of
  its own goes in `frontend/lib/page-search.js` and the header leaves its search
  out (Airbnb's help center does this); a list or a business page keeps the
  header's field and changes what it searches (`SEARCH_SCOPES`, as a Wolt
  venue page).
- **One label, one control.** The same words on two or three controls in the
  page body, less than a screen apart (not on every card of a list, and not a
  call to action repeated at the bottom of a long page). *script* (`Same label
  on two controls`, WARN: read it, some are a sticky copy on purpose).
- **One heading, once.** The same heading twice in the body. *script*.
- **The same thing in other words.** Two blocks that do one job («חיפוש» and
  «מה מחפשים?»), a filter shown as chips and again in a sheet on the same
  screen. *eyes* — no script can tell two wordings mean the same.

### Layout across widths (Sapir 15/12)

The spec rows are held by `frontend/e2e/flows/76-discovery-bar-parity.spec.ts`
(PR #6632, CI on every PR); the *script* rows by the sweep's cross-width and
band checks (above, «How it runs»).

- **The search sits on the page axis.** At 768, 1024 and 1280, and at every
  width on home, the header search's centre is within 4px of the page centre.
  *spec 76* «the search sits on the page axis». Sapir 15/12 («החיפוש לא נמצא
  במרכז»); Airbnb header.
- **A bar's controls look alike.** In a DiscoveryBar, the city control,
  «סינון» and the first chip share one height, border radius and border
  width. *spec 76*. Sapir 15/12 («שיהיה יותר יפה ויתאים לעיצוב»); Airbnb and
  Booking filter rows.
- **Home search behaves the same on phone and desktop.** At scroll 0 it sits
  under the title, below the header; scrolled, it docks at the top (y ≤ 16),
  on the axis. *spec 76* «docks at the top». Sapir 15/12 («כמו Airbnb»).
- **Same choices at every width, none twice.** The union of row, «סינון»,
  city dialog and home tiles is equal at phone, 768 and 1280, minus a KNOWN
  list with reasons; no choice is both on a row and in «סינון» at any of them.
  *spec 76*; the sweep's inventory finds the same at any route, *script*.
- **The desktop bar is one row.** At 768, 1024 and 1280 the slots' midlines
  are within 6px, and the city slot is no wider than its control by more than
  32px. *spec 76*; a row that wraps on a wider screen than one where it fits
  is HIGH in the sweep, *script*.
- **No break between the fixed widths.** Overlap, past the edge, past the
  container, a floating element over text and an inverted wrap, 320–1440 in
  40px steps. *script* (band).

### States (CLAUDE.md, the 5-state rule)

- **Every list and filter at 0 / 1 / many, each reveal open and closed.**
  The empty list says what to do next (Nielsen #9; Baymard: a filter that
  returns nothing offers to clear it). *eyes*, on a seed that has each count.
- **Applied filters are shown and removable in one tap**, with the result
  count. Source: Baymard, product list and filtering. *eyes*.
- **Loading and error states** have their own look; nothing jumps when the
  data arrives (CLS ≤ 0.1, web.dev's largest session window; Chromium
  only). *script* (`Layout shift`, `Still
  loading`); the error state *eyes*.

### Words that run long

- **A long city or business name** (e.g. «קיבוץ גבעת חיים מאוחד», a 40-letter
  business name) wraps or truncates on purpose, never pushes the layout
  sideways. *script* (`Horizontal overflow`, `Clipped by overflow:hidden`) when
  the seed has one; otherwise *eyes* with a long name seeded.

### Reading and reaching

- **Text at 200%** (WCAG 1.4.4) and **320px width** (WCAG 1.4.10 reflow): no
  loss of content, no sideways scroll. `e2e/flows/94-every-page-big-text`
  opens every page at 200% on a phone, a dialog or a closed row by *eyes*;
  the 390 run covers reflow by *script*.
- **Tap targets** 44px on a phone, 32px from 768px up (docs/DESIGN.md; Apple
  HIG 44pt, Material 3 48dp, WCAG 2.2 2.5.8 is the 24px floor). *script*.
- **Keyboard and screen reader**: every control reachable by Tab in reading
  order, focus visible and not hidden under the sticky header (WCAG 2.2
  2.4.11), names in Hebrew. *script* for axe (`axe <rule>`); Tab order *eyes*
  on the changed page.
- **Images** load and have alt. *script*.

### Past the first screen (Sapir 15/12)

The first screen is measured at the top, with every overlay closed. Two bugs
passed it on 15/12: a second city field inside the «סינון» sheet, and a sticky
bar pinned under the header after a scroll. So the script also measures:

- **Scrolled** (*script*): down 900px, then up 300px (a header that hides on
  the way down comes back on the way up). No two visible sticky or fixed bars
  overlap by more than 2px.
- **An overlay open** (*script*): the «סינון» button and the city button are
  opened in turn. No city, search or sort control inside the dialog when the
  page behind it already shows one; the button that opened the dialog does not
  count. The dialog closes on Escape. Whether the rest of what the dialog holds
  belongs there is *eyes*.
- **Back** (*script*): scrolled 600px into the list, the first same-site link
  in view is opened and Back is pressed. The address is the same and the
  scroll position is within 50px. A page that moves the script's own scroll is
  not judged, and says so.

A page without the button, the length or the link reports that state as not
run (`states` in `report.json`), never as passed.

### The first screen

- **The first screen says what the page is and offers one next step.** The
  script prints how many controls are in it (`firstScreenControls`) and flags
  zero; whether the main action stands out is *eyes* (Nielsen #6, recognition
  over recall; Material 3 one primary action per screen).

- **On a computer, a main action below the first screen beside an empty column.**
  *Script* (WARN, `placementChecks`): at 1024px and wider on the initial screen;
  a visible grid or flex side column overlaps the main column in the first
  screen by at least 24px. It has at least 120px of room and its content either
  ends above the fold or is at least half a screen above the action. A scrolled
  capture is not measured. This is a placement
  prompt for the reviewer, not a tap, accessibility, or design verdict.
  `report.json` keeps the placement measurement flag and `keyActions` coordinates.
  To limit the existing four-width sweep to desktop, use `--widths 1024,1280`.

## What runs elsewhere, and is not repeated here

Ready-made rule sets this list draws on: axe-core (running, in screenChecks),
Lighthouse CI (approved, after each prod deploy), ReDeCheck's five responsive
layout failure classes (Walsh et al., ISSTA 2017; the sweep), and
Hendrickson's test heuristics (the `edge-case-sweep` skill).

- **jsx-a11y**, the whole recommended set, on every PR:
  `frontend/eslint.config.mjs` (MEH-3829), held by `npm run lint:ratchet`.
- **Lighthouse CI** (accessibility, SEO, CLS and byte budgets) after each
  production deploy on five pages: `scripts/checks/lighthouserc.cjs`
  (MEH-2749), run by `.github/workflows/post-deploy-checks.yml`.
- **CLS on every E2E page load**: the load guard of
  `frontend/e2e/flows/_load-guard.ts` (MEH-3809).
- **Real-user CLS per route**: Sentry.
- **Pixel diffs of key pages**: `frontend/e2e/visual/` (VRT).

### Target and interaction boundary

The CLI accepts loopback fixtures or canonical FoodMamkor deployments. Deployed sweeps block mutation requests and do not click overlays or Back links. Overlay and Back probes run on loopback fixtures only; the deployed report records that they were not run. Signed-in roles require a fresh local staging-only demo Playwright --storage-state file provisioned by the existing fixture workflow. The sweep verifies the requested seeded email and role once using the canonical staging read-only /api/auth/me endpoint. A mismatch or unavailable endpoint stops before opening any signed-in page. It does not collect demo passwords, log in, refresh the session, copy auth state to output, or create screenshots in signed-in mode. The signed-in text report is written into a new mode-0700 output directory (use a new --out on reruns); review the private report before sharing it. HTTP failures and alternate destinations are not counted as measured.

The runner passes HTTP reads only to the exact selected origin and handles each request without following redirects; WebSocket connections, external resources, and mutation requests are blocked. Routes with visual resources withheld by this boundary are marked not checked, so a restricted capture is not evidence that the deployed page is clean. The public sitemap is queried by a standalone, unauthenticated request context; a protected or redirecting sitemap is reported unavailable and is not used as a sample source. A route is recorded as covered only when the same route/sample was measured at **all requested widths**. Partial results retain the measured and missing widths in coverage.json and do not enter sweep-list.txt.
