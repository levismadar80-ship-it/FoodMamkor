# Uptime probe always on a GitHub-hosted runner (MEH-4071, 03/12/2026)

**Target:** `.github/workflows/uptime.yml`. `.github/**` is denied to CC edits
(security.md), so the change is prepared here and committed through the web
editor.

## Why

On 30/11/2026 the repo was in private CI mode for a few hours (MEH-3453), so
the probe job took the `self-hosted` label. Run 46469947831 (17:08 UTC) sat
`queued` for 13.5 hours: the self-hosted runner on Sapir's PC took PR Checks
and Deploy, never the probe. `concurrency: uptime-probe` keeps one pending run,
so each new tick cancelled the one before it: 25 ticks from 17:35 UTC on 30/11
to 06:21 UTC on 01/12 ended `cancelled` (read from
`actions/workflows/uptime.yml/runs` on 03/12). For those 14 hours only the
Sentry uptime monitor watched production. The mode went back to public, but a
job keeps the label it got when it was created, so the stuck run never moved
until it was cancelled by hand at 06:57 UTC on 01/12. Every tick since then
ran on `ubuntu-latest` and passed.

The same thing happens again on the next switch to private mode, and in
private mode it happens on every tick that lands while the runner is busy or
the PC is off. A probe that waits behind CI, or depends on one PC being on,
does not do its job.

## Choice

Three options were on the card:

- **(a) always `ubuntu-latest`** (this patch). The probe no longer shares a
  queue with CI and does not depend on the PC. Cost in private mode: one
  GitHub-hosted Linux job a tick. Runs since 01/12 took 20–40 s, so each is
  billed as 1 minute: 48 a day, about 1,440 minutes a month (an estimate; a
  tick that runs past a minute bills 2). That is inside the 2,000 included
  minutes of a private repo on GitHub Free. In private mode the only other
  GitHub-hosted job is the weekly `ios-safari-check.yml` on macOS, which
  bills at 10× and skips in private mode (SYSTEM_MAP). In public mode nothing
  changes.
- **(b) a second self-hosted runner with its own label.** Free in minutes, but
  it is still the same PC: when the PC sleeps or is off, the probe stops
  exactly when it may be needed. Also a setup step on the PC.
- **(c) cancel the zombie run only.** Already done on 01/12; it fixes that day,
  not the cause.

(a) is the only one where the probe keeps running whatever state the PC and the
CI queue are in.

## What changes

- `runs-on` of the `probe` job: the `CI_MODE` expression → `ubuntu-latest`,
  with a comment saying why.

Nothing else: same cron, steps, concurrency and timeout.

Expected sha256 of the committed file: `b8e1651c5a3aacb556a119343f542bbcd4f1992b6de978562e7cfc27eda3f133`

## Check after applying

The next scheduled run starts on `ubuntu-latest` within a few minutes of its
cron tick (job log «Runner name: GitHub Actions …»), and none of the next 48
runs is `queued` for more than 30 minutes (card DoD).

## Diff

```diff
--- a/.github/workflows/uptime.yml	2026-12-03 15:13:27.341444340 +0000
+++ b/.github/workflows/uptime.yml	2026-12-03 19:30:38.316389366 +0000
@@ -20,7 +20,11 @@
 jobs:
   probe:
     name: Probe /, /api/health/readiness, Google Places, WhatsApp, email, the OSM map tiles and the user journey
-    runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
+    # MEH-4071: always GitHub-hosted, in both CI modes. A probe that waits in
+    # the self-hosted runner's queue behind PR Checks is not a probe: on 30/11
+    # one run sat `queued` for 13.5 h, and `concurrency` cancelled the 25 ticks
+    # behind it, so nothing watched production. One short job a tick (~1 min).
+    runs-on: ubuntu-latest
     timeout-minutes: 12
     env:
       HOME_URL: https://mehamakor.co.il/
```
