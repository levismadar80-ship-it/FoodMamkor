# Reliability target and error budget (MEH-4448)

Sapir approved this on 23/12/2026, together with the slowness alert and the
check after a release. It follows Google's example error budget policy (SRE
Workbook, sre.google/workbook/error-budget-policy; read through search results,
because the site is not reachable from the cloud environment).

## The target

Over any four weeks, on production:

| What a visitor meets | Target | So the budget is |
|---|---|---|
| The server answers instead of failing (no 5xx) | 99.5% of requests | 5 failures in 1,000 |
| The server answers within 2 seconds | 99% of requests | 10 slow answers in 1,000 |

Counted: every backend request a visitor causes. Not counted: `/mcp` (long
streams for AI assistants), health checks and admin screens. Time in the
visitor's own browser and network has its own target, below.

**What the site does now is not written here**, because it changes every day.
`python scripts/release/reliability.py queries` prints the Sentry searches, and
`reliability.py budget --last28 …` turns their counts into the share of the
budget spent (the release thread runs both, RELEASE_CHECKLIST.md §א׳). The
targets sit just above what the site did when they were set ("History" below);
tighten them when four weeks in a row use less than half.

Sentry records 1 production request in 10 and multiplies. Counts are estimates,
and 10 can be one request.

## In the visitor's own browser

Sapir approved this on 23/12/2026. Google's "good" limits (web.dev/articles/vitals,
read through search results), for three quarters of real visits over 28 days:

| What a visitor meets | Limit |
|---|---|
| The main content is on the screen (LCP) | 2.5 s |
| The page jumps while it loads (CLS) | 0.1 |
| A tap or a key press shows something (INP) | 200 ms |

Today's values are not written here: `reliability.py vitals --last28 …` prints
them, once for everyone and once for Safari on iPhone (below). What was measured
when the limits were set, and the slow taps on Safari, are under "History".

**Reading a slow tap:** Sentry files a tap under the page the visit began on, so
a slow tap on a business page looks like one on the home page. Read Safari 26
and 27 apart (`browser.version`) before looking for a cause in our code: Safari
has had bugs in this measure (WebKit 305251, read through search results only).

**A rule we learned on the way (Chromium slowed down, not an iPhone):** a value
written on `<html>` makes the browser work out every element again.
`--home-dock`, `--bottom-nav-clearance` and `--section-nav-h` were each written or
removed there just after a new page was added, so the page was worked out up to
three times. Remove such a value in the same step as the page it belongs to (a
layout effect), write it after the paint, or put the usual value in globals.css
and write nothing. This makes opening a business page lighter; it is not known to
change the iPhone row above.

- Each number is judged by its own readings, at least 200 by Sentry's estimate
  (about 20 recorded). A browser that does not report one, or hardly does (Safari
  and CLS), is not judged on it: NOT ENOUGH DATA, never MET. Page loads are not
  the count: most of them carry no reading.
- INP here is Google's own measure: Sentry takes it from the `web-vitals` library.
  A visit is reported again when it leaves and returns to a slower tap.
- Not counted: admin screens and headless browsers.
- Before a release: `python scripts/release/reliability.py vitals --last28 …`,
  once for everyone and once for Safari on iPhone. `queries` prints the searches.
- MISSED does not hold a release. It makes that number the next speed task.
- No alert: a day has a few dozen recorded visits, too few for an alarm that
  is right.

## The rule

| Budget spent | What is released |
|---|---|
| Under 75% | Everything |
| 75% to 100% | Everything, and the next task is a reliability fix |
| 100% or more, on either row | Only reliability fixes, security fixes and fixes for a broken flow, until the last four weeks are back under 100% |

- The release thread checks it before it opens a release
  ([RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) §א׳). Features keep merging to
  staging; they wait there.
- Sapir can release a feature anyway. The release PR then says so and quotes her.
- One incident that used more than 20% of a budget gets a write-up in
  `docs/INCIDENTS/`.

## The alerts

Both live in Sentry, project `mehamakor-backend`, and email the Sentry account's
members through the alert "האתר איטי או מחזיר שגיאות".

| Monitor | Fires when | Why this level |
|---|---|---|
| [11362896](https://df7d71a2ad7a.sentry.io/monitors/11362896/) | 100+ page reads took over 2 s within 30 minutes | A count, not an average: at night one slow request moves an average. 16–22/12 had four hours with 100 or more, and none after 21/12 05:00 UTC |
| [11362901](https://df7d71a2ad7a.sentry.io/monitors/11362901/) | 50+ failed answers (5xx) within 15 minutes | The overload guard's 503 opens no Sentry issue, so nothing reported it |

**When one fires:** open the monitor and read which routes are slow or failing.
A release in the last day → run the check below. No release → `docs/MONITORING.md`
§6 for the platform, then the database pool (`db_pool_exhausted` in Sentry).

## After a release

`.github/workflows/release-check.yml` does this every hour for the first day of
a release (`scripts/release/release_check.py`, Sapir's choice of 23/12/2026). It
reads the counts from Sentry with a read-only token, compares them with the
last release that met both targets, and:

- ROLL BACK opens one GitHub issue assigned to the owner, so her phone gets it.
- WATCH opens it only when it still holds two hours after the release.
- KEEP within the targets closes the issue, also after the first day, or once a
  roll-back put the earlier release back.
- Each verdict is reported once for a release. The verdict of every run is in
  the run's log.
- No answer (token refused, nothing in Sentry) opens its own issue and turns the
  run red. It never counts as KEEP.

It never rolls back by itself. The baseline needs 500 requests.

**A slow release can be a slow machine (28/12/2026, release 1.5.52).** Railway
puts each deploy on a machine of its choice, they are not all alike, and no
setting picks one. When the finding is only about speed, the check also compares
`/health/readiness`, which does the same small work in every release. If that
takes 1.5 times as long or more, the issue recommends redeploying the same
release and measuring again after an hour, and going back only if it is still
slow. A redeploy changes the machine often, not always. The counts of a release
cover its whole life, so after a redeploy look at the last hour in Sentry: the
issue itself closes with the next good release.

By hand, when the workflow is off or for an older release:

1. `python scripts/release/reliability.py queries --new <new sha> --old <old sha>`
   prints the Sentry searches. The thread runs them through the Sentry connector.
2. `python scripts/release/reliability.py after --before <old> --after <new>`
   prints the verdict.

| Verdict | Do |
|---|---|
| KEEP | Write it in the release PR |
| WATCH | Check again after an hour |
| NOT ENOUGH DATA | Check again when there are 500 requests |
| ROLL BACK | Tell Sapir at once with the numbers, and prepare [release/ROLLBACK.md](./release/ROLLBACK.md). She decides: a release with a migration cannot simply go back |

ROLL BACK means 2% failures or 5% slow answers, at least 50 of them, and at
least three times the release before. Over those rates without the other two is
WATCH, and the line says which one is missing. WATCH also means above the target
(0.5% or 1%), worse than before, and at least 30 of them. Checked on real releases: the one of 06/12 22:02 UTC gets
ROLL BACK from its first hour alone (2.6% failed, 6.8% slow); it stayed on
production for 23 hours. The one of 22/12 gets KEEP.

**What this does not see:** a page that is wrong but fast, an error only in the
browser (Sentry's frontend project), and a broken action few people use. The
smoke, render and E2E checks cover some of that.

## History: what was measured when the targets were set

Kept for the reasons above; not the state today. Today's numbers come from
`reliability.py` (budget, vitals, after). `scripts/checks/slo-figures-guard.sh`
holds the targets and limits in this file equal to the constants in
`scripts/release/reliability.py`, the one place they live.

**Requests, 25/11 to 22/12/2026:** about 508,000. Failed: 960 (0.19%, 38% of the
budget). Over 2 seconds: 4,500 (0.89%, 89% of the budget), more than half of
them on 07–09/12, 16/12 and 20/12.

**In the browser, 28 days to 23/12/2026:**

| What | Everyone | Safari on iPhone |
|---|---|---|
| LCP | 1.8 s | 1.3 s |
| CLS | 0.013 | too few readings (about 5) |
| INP | 120 ms | **476 ms** |

So the site met all three, and Safari on iPhone missed the third. That row was
only about 40 recorded taps from 26 visits. Among them, three taps on /producers
that read 11 to 15 seconds, all on 09/12 and on one release, unexplained. The
others mostly read 430 to 530 ms, in several releases, all on Safari 26. Safari
27 had few readings: 16 to 48 ms, and one of 224.

**Where those taps were (read tap by tap on 23/12):** on the business page
itself, on blank space, on text and on gallery photos, not on the card that
opens it. Our code answered in 1 to 15 ms; the other 440 to 500 ms were before
the browser's next picture. Of five followed in full, two came in the same
quarter of a second as a move to another page. The cause was not proven.
