# frontend/e2e/CLAUDE.md: notes

## Conventions specific to this dir

- No mocks since MEH-417: mocks hid real backend bugs.
- «**Playwright best practices are linted** (MEH-4707…»: MEH-4707
- «`await expectSeen(x)`) in the same block (MEH-38…»: MEH-3880
- «`mouse.wheel`, which throws in the nightly iPhon…»: MEH-4781

## Cloudinary image delivery is stubbed suite-wide in `flows/` (MEH-1925)

- CI traffic once took the plan to 506%.
- «`browser.newContext` (MEH-4708).…»: MEH-4708

## Other `flows/_*` helpers

- `_redact-reporter.ts`: MEH-3607.
- «`flows/_unstubbed-me-guard.ts` (installed by `_clo…»: MEH-2957
- «`flows/_load-guard.ts` (installed by `_cloudinary-…»: MEH-3809
- «`_verify-finding.mjs` (this root) is for probes, n…»: MEH-3814
- «`_screen-checks.mjs` — `screenChecks(page)` measur…»: MEH-3816
- «`flows/50-returning-visitor-no-shift.spec.ts` — lo…»: MEH-3858
- «`flows/57-first-frame-controls.spec.ts` — on the p…»: MEH-4064
- «`flows/69-viewport-parity.spec.ts` — at 390 and at…»: MEH-4547
- «`flows/73-owner-dashboard-sweep.spec.ts` — every o…»: MEH-4503
- «`flows/74-home-nav-no-shift.spec.ts` — a client na…»: MEH-3080
- «`flows/78-cut-labels-phone.spec.ts` + `flows/_cut-…»: MEH-4778
- «`flows/60-first-load-js-budget.spec.ts` — gzip KB…»: MEH-4277
- «`flows/95-every-page-slow-and-failed.spec.ts` — th…»: MEH-4467
- «`flows/96-every-page-press-twice.spec.ts` + `flows…»: MEH-4467
- «`flows/_stable-catalog.ts` — a spec that picks "so…»: MEH-3845
- «`flows/_answered-404.ts` — `gotoAfterAnswered404(p…»: MEH-1899
- «`flows/_settled-field.ts` — `settledField(page, te…»: MEH-2323, MEH-3835
- «`flows/_hydrated.ts` — `hydrated(locator, label)`…»: MEH-4176, MEH-4169
- «`flows/_tap-steal.ts` — `findTapSteals(page)` repo…»: MEH-4300
- «`flows/_real-touch.ts` — what a finger does that `…»: MEH-4300
- «`flows/_random-taps.ts` + `flows/82-random-taps.sp…»: MEH-4300
- «`flows/_layout-settled.ts` — `layoutSettled(locato…»: MEH-3449
- «`flows/_seen.ts` — `expectSeen(locator, label)` as…»: MEH-4131
- «`flows/_flash-detect.ts` — `recordStrips(page, fps…»: MEH-4167, MEH-3983, MEH-4363
- «`flows/_save-after-edit.ts` — `clickSaveAfterEdit(…»: MEH-3685
- «`flows/_pick-city.ts` — `pickCity(scope, typed, op…»: MEH-3488, MEH-3486
- «**A dead or unused origin in a spec uses a port be…»: MEH-3451

## Canonical pattern

- «can share the selector (MEH-3834).…»: MEH-3834

## Gotchas

- «**Google sign-in in a spec** (MEH-3690): our own b…»: MEH-3690
- «singleton (MEH-274) is gone with Google's render…»: MEH-274
- «**`.test` TLD trap** (MEH-353): test fixtures must…»: MEH-353

## Every form, nightly (MEH-4467)

- `flows/97-every-form.spec.ts` + `flows/_form-check.ts` + `form-list.ts` — every form on the site is sent empty, with mistakes, right while the server fails, with no network, after the sign-in ended, and right (MEH-4467): each time words are seen and announced, a wrong form saves nothing, a failed one keeps what was typed, a saved one is there after a reload. Every photo field gets a wrong file, a failing server, no network and a photo that works (`UPLOADS`). A new form or photo field gets an entry in `form-list.ts` (`__tests__/FormListCoverage.test.js` fails without it); a form that saves empty on purpose, or whose button is locked, says why there. In CI the self-tests run in every E2E run and the forms at night, in the job «Every form (nightly)», on a database of its own: they save real rows, so never against staging. Run locally on a fresh example database before a PR that adds a form. Not seen: words typed behind a sign-in that are lost when it ends (the page moves to /login; the person is told), two windows, a very long text, the AI readers, the wording of a refusal.

## The gallery of every page (`e2e/gallery/`, MEH-4467, 26/12/2026)
`every-page.pictures.mts` takes a picture of every page of `axe-routes.ts` per
role, and of the owner home's states, at 390 and 1280. `scripts/qa/gallery-site.mjs`
compares them with the last night's through reg-cli, and the nightly job «Every
form» of `e2e.yml` publishes the page on GitHub Pages. To read it as a list, open
`reg.json` beside the page. It is not a test and blocks no merge.

The pages are public, so the spec refuses any address but localhost, and the job
has a backend of its own. Never point a local site at another API and publish.

## Every window, nightly (MEH-4467, Sapir 30/12/2026)
`e2e/window-list.ts` lists every window of the site: its file, the page, who sees
it and the steps that open it. `gallery/every-window.pictures.ts` opens each one
on 390 and 1280, checks what is cut, sideways scroll, small buttons, axe and
closing, and puts a picture in the gallery. A window that does not open fails
the night; it is never a skip. `flows/103-every-window.spec.ts` plants each fault
to see it caught, and `__tests__/WindowListCoverage.test.js` stops a window
that is not on the list. A window that opens only when there is something to lose
gets its row in `backend/scripts/example_windows.py`. Not seen: the phone's own
windows (share, photo picker, Google sign-in), what happens after the button is
pressed (the forms check does that), Safari.

## A heading pressed under the block above it
`screenChecks` warns about it on every captured screen; `flows/80-small-targets-phone.spec.ts`
fails on it on the public pages.

### What a check does not see, and dated reasons (moved 29/12/2026, MEH-4467)

- flows/94: Not seen: words behind another control's background; what a press opens (spec 96), but a window any flow opens is read too (`_state-checks.ts`).
- flows/96: Not seen: a switch whose two presses send «on» then «off», a write that leaves late (a debounce, a delete with «ביטול»), and a form that refused its values; the test's `pressed` attachment lists it all.
- flows/95: Not seen: a dialog, a closed row, server reads, which failed read the message is about.
- flows/88: Not seen: whether a ring is drawn, and what only a press opens (91).
- flows/_login-submit-diagnostics.ts: Some specs still set `trace: "retain-on-failure"` for a flake not yet explained; drop it from a file once its flake is closed.
- `_axe-scan.mjs`: axe crashes on a page with a map and files its contrast as «incomplete», so the map pages passed without being read (MEH-4467).
- `flows/_page-looks.ts` also asks: headings pressed together, dark at both sizes, our sentence said three times.
