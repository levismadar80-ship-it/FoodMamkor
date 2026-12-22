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
visitor's own browser and network is not in here.

**Measured 25/11 to 22/12/2026:** about 508,000 requests. Failed: 960 (0.19%,
38% of the budget). Over 2 seconds: 4,500 (0.89%, 89% of the budget), more than
half of them on 07–09/12, 16/12 and 20/12. The targets sit just above what the
site already does, so they can be kept; tighten them when four weeks in a row
use less than half.

Sentry records 1 production request in 10 and multiplies. Counts are estimates,
and 10 can be one request.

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
members through the alert «האתר איטי או מחזיר שגיאות».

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
