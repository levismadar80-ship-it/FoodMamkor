# Patch — new workflow `ios-safari-check.yml`: Safari on an iOS Simulator, weekly (MEH-4167)

> **Status: applied** 02/12/2026 (commit b31f8dc, sha256 matched). Prepared 02/12/2026. Sapir chose it in thread «Fix
> top-of-page rendering glitch» (decision card, «קודם 3, אחר כך 1»). The file
> to paste is [`ios-safari-check.yml`](./ios-safari-check.yml), byte for byte,
> as `.github/workflows/ios-safari-check.yml` (the sandbox cannot write
> `.github/workflows/**`). The register row moves to `applied` in the PR that
> carries the workflow.

## 1 · Why

MEH-4161: on an iPhone, Back from a business page to `/producers` left the
header band unpainted for 2–5 frames. Measured 02/12: Chromium and Playwright's
Linux WebKit both paint it on every frame (3 rounds on prod, video), so no
existing test can see this class of bug. The only free engine that is the
iPhone's own is Safari in Apple's iOS Simulator, which needs macOS.

## 2 · What it adds

- **When:** Monday 03:40 UTC, and by hand (`workflow_dispatch`, input
  `base_url`, default production).
- **Where:** `macos-15`, GitHub-hosted. Free: the repo is public, and standard
  runners on a public repo are not billed. Skipped in private CI mode
  (MEH-3453), where the only runner is Sapir's PC.
- **What:** boots an iPhone simulator (newest iOS runtime, a plain iPhone),
  enables safaridriver, runs `scripts/ios-sim/back_check.py`: 3 × `/producers`
  and 1 × `/`, list → third visible card → Back, screen recorded with
  `simctl io recordVideo`. `scripts/ios-sim/flash_detect.py` then looks for a
  strip of the screen that changes and returns within 150 ms, in the 2.5 s
  after each Back.
- **Result:** exit 1 (red) on a flash, 2 when the run proved nothing (a step
  failed, under 10 s of video), 0 clean. The video, `findings.json` and, on an
  early stop, a screenshot are uploaded as the `ios-safari-check` artifact
  (14 days).

## 3 · What it does not do

- **The Safari rounds do not swipe.** Their Back is `history.back()`. The
  native swipe Back is measured separately, before them, by
  `scripts/ios-sim/swipe_host.py` in a WKWebView host app (MEH-4167, 10/12),
  not in Safari itself. It swipes Back from a business page to `/producers`
  (4 rounds, which decide «proves nothing»), and 2 rounds each on home,
  `/events` and `/rescue`. A gap there counts, but a page with no card that
  day (no live bag) does not void the run.
- **Public URLs only.** The address bar is in the video, so a Vercel bypass
  secret in a URL would be published in the artifact. Staging and previews are
  out until there is a way in without a URL secret.
- **Not in an aggregator.** It is its own required check on release PRs
  (§5b), not part of `CI gate`.

## 4 · Evidence for the detector

On Sapir's iPhone recording of 02/12 (35 s, 60 fps) it finds exactly the three
flashes found by hand — 9.12 s (white + band, 67 ms), 13.30 s (band, 83 ms),
16.15 s (band, 33 ms) — and not the two iOS swipe animations. On a Playwright
WebKit recording of the same path on prod it finds 0.
`tests/test_meh4167_flash_detect.py` holds both, on strip means cut from that
recording (`tests/fixtures/meh4167_iphone_back_strips.json`), plus synthetic
edges; shown red when the detector is broken (return check disabled: 4 red;
length limit removed: 1 red).

## 5 · Not verified until the first run

- safaridriver driving the simulator with `safari:useSimulator` and
  `safari:deviceUDID`. Apple's forum says simulators need no Remote Automation
  switch since iOS 14; not tried here (no macOS in the sandbox).
- The runner image's simulator runtimes and the picker's choice.

**First run, 02/12 (run 46954206698): failed before recording.** The session
timed out «finding or launching a compatible remote Safari» on the freshly
booted simulator. `open_session` in `scripts/ios-sim/back_check.py` now
launches Safari in the simulator first and retries 3 times (no workflow
change); the next run is the check of that fix.

**Second run, 02/12 (run 46979590683):** the session opened, then a step
stopped on an empty `TimeoutException`, and the artifact cannot be downloaded
from the sandbox (blob host blocked). The log now names the step (`STEP`) and
prints the page state (`describe_page`), so the next run says where it stopped.

**Third run, 03/12 (run 47059703362):** the session opened and the list
loaded, then the click on the 3rd card did not navigate («open the 3rd card»).
The card is now clicked from the page (`arguments[0].click()`, links deduplicated
by href), PR #5724.

**Fourth run, 03/12 (run 47069842055):** the three `/producers` rounds passed;
the `/` round stopped at «Back to the list» with the page still at
`/producers`, so the whole run failed before any recording was analysed.

**Paused, 03/12.** After four runs, each stopped by a different simulator or
WebDriver step and none by the detector, the check is paused: the workflow is
disabled (`disabled_manually`), so neither the Monday cron nor a run spends
macOS minutes. The same flash rule now runs on every PR in Chromium through
E2E spec 58 (`frontend/e2e/flows/_flash-detect.ts`, PR #5727); only an
iPhone-only paint bug still needs this simulator run.
To resume: `gh api -X PUT repos/<owner>/<repo>/actions/workflows/ios-safari-check.yml/enable`,
after either of the two fixes not yet made: analyse the rounds that finished
even when a later round stops, or drop or repair the `/` round.

The first `workflow_dispatch` run after the paste is the check: its video is
read before the card closes.

## 5b · Release gate (Sapir 10/12, MEH-4167)

Sapir approved a required iPhone check on every release PR, at no cost. She
set the account's Actions budget to $0 with «Stop usage when budget limit is
reached» (10/12 10:41 IL), so macOS minutes come only from the included
usage: $12 a month on GitHub Free, macOS at $0.062/min, about 190 minutes
(docs.github.com «GitHub Actions billing»). The workflow changes to fit:

- **Trigger:** `pull_request` to `main` (opened, synchronize, reopened,
  ready_for_review), plus `workflow_dispatch`. The Monday cron is removed
  (100 minutes a month the gate needs more).
- **Private mode:** no longer skipped. A GitHub-hosted Mac is the only way to
  run it; the self-hosted runner is not a Mac.
- **Gate mode** (`IOS_GATE=1`, PR runs only): the default device only (no
  iOS 26), no `site-cache` A/B, no Safari `history.back()` rounds. About 12
  minutes instead of 25, so about 15 releases a month fit.
- **Target:** staging (`https://staging.mehamakor.co.il`), which carries the
  release's code. Vercel protection is passed with
  `VERCEL_AUTOMATION_BYPASS_SECRET` in a header of the host app's first
  request, only for a launch on `BYPASS_ORIGIN` (never the example.com
  baseline); Vercel's cookie carries the rest. Never in a URL, never logged.
  `tests/test_meh4167_swipe_check.py` holds the host rule.
- **Red** = a gap or a blank frame after a swipe (`swipe_host.verdict`), or a
  run that proves nothing (2), or no minutes left that month (the job does not
  start). The merge captain reads the run before the release merges.
- **Required:** the check `ios-safari` goes into the `main` ruleset only after
  this workflow is on `staging`; before that, a release PR would wait forever
  for a check that never reports.

## 6 · How to apply

Web editor (Claude in Chrome), on the PR's branch: Add file →
`.github/workflows/ios-safari-check.yml`, paste [`ios-safari-check.yml`](./ios-safari-check.yml),
commit. sha256 of the committed file must equal the prepared one. Then move
the register row to `applied`.

The new `cron:` line also needs a row in `docs/JOBS.md`:
`tests/test_meh3599_jobs_map.py` reads every cron in `.github/workflows/` and
fails without it. In the PR that applies the file, run
`UPDATE_JOBS_MAP=1 pytest tests/test_meh3599_jobs_map.py` and commit the
regenerated table.
