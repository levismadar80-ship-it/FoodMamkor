# Known technical debt — the register

Things we know are not best practice, chose not to fix yet, and must not
forget. One row per item. Kept in the repo so every session and every account
sees the same list (Linear is at its free issue limit; project memory is per
account).

How the big teams do it: a **tech-debt register** next to the code (Atlassian,
«Technical debt register»), each item with its risk and a **trigger** that
says when it must be fixed, not only a date (Martin Fowler, «Technical Debt
Quadrant»: deliberate debt is fine when it is recorded); a risk register with
an owner and a review date (ISO 31000). Google files each one as a tracker bug
and links it from a `TODO(b/…)` in the code.

## Rules

- **Add a row** when an audit, a review or a PR decides not to fix something
  real. Say where it is (`file:line`), what breaks if it is left, why not now,
  and what makes it due.
- **Remove the row in the PR that fixes it.** The PR body names the row.
- **Reviewed monthly** with the skills scan in `docs/ops/recurring-checks.md`:
  a row whose trigger has fired becomes work (a card, or a PR).
- A security finding that is exploitable is never parked here; it is fixed.

## Open items

| # | Item | Where | Risk if left | Why not now | Due when |
|---|---|---|---|---|---|
| 1 | APScheduler runs up to 10 job threads, each with its own DB session, but only 2 pool connections are reserved for it | `backend/app/startup.py` (`BackgroundScheduler`), `backend/app/db_bulkhead.py` `POOL_HEADROOM` | Several jobs at once take request connections; requests wait up to 30 s, then 500 | Jobs are daily/hourly with `max_instances=1`; never seen in prod | A pool-timeout error in Sentry, or a new job that runs more often than hourly. Fix: `ThreadPoolExecutor(2)` |
| 2 | Multipart routes parse up to 1000 parts before the route checks the file count | `backend/app/routers/menu_import.py` (`MAX_FILES` check after parsing) and other multipart routes | CPU and temp-file churn from one 6 MB request of tiny parts; memory is bounded | Body cap (6 MB) and rate limits bound it | Any abuse seen in logs, or the next change to these routes. Fix: Starlette `max_files` / `max_fields` on the form |
| 3 | HIBP password check opens a new `httpx.AsyncClient` per call | `backend/app/services/password_policy.py` (`_check_hibp`) | A few hundred ms extra TLS setup on register and password change | Fail-open with a timeout; rare | Signup latency complaint, or the next change to `password_policy.py`. Fix: one shared lazy client |
| 4 | Other services still use module-level `httpx.post` (new connection per call) | `google_code_exchange.py`, `whatsapp.py`, `routers/google_rating.py`, `page_revalidate.py`, `indexnow.py`, `credential_probes.py`, `google_profile.py` | Extra latency per call | Rare calls; the hot one (semantic search) is fixed in PR #6780 | When one of them shows up as slow in traces |
| 5 | `settings.anthropic_model` (`claude-opus-4-6`) is declared but read by no call site | `backend/app/config.py`, `docs/ENVIRONMENT.md`, `docs/env-registry.toml`, `docs/privacy/code-markers.tsv` | Misleading docs; the privacy marker names the wrong model | Removing an env var touches Railway and docs; needs Sapir's OK (no env changes without asking) | Next env-vars cleanup |
| 6 | `producer_risk` builds a new Anthropic client on every risk score, with the SDK default 2 retries | `backend/app/services/producer_risk.py` (`_call_anthropic`); also `routers/health.py` per probe | A new connection pool per signup; up to ~30 s on a slow API | Background task, once per signup | Next change to `producer_risk.py`. Fix: cached client, `max_retries=1` |
| 7 | No server-side `fallbacks` on Opus 5.5 calls: a safety refusal ends the read with «could not read» | `menu_reader.py`, `kashrut_cert_reader.py`, `group_suggester.py`, `form_filler.transcribe` | Rare refusals show the owner the manual path | Beta feature; refusals not seen in logs | First refusal logged in Sentry or the AI budget logs |
| 8 | Prompt-cache hits are logged at debug only, so prod cannot show whether chat caching works | `log_cache_usage` callers in `routers/chat.py`, `routers/chat_owner.py` | Paying full input price without knowing | Needs a decision on what to log | Next AI cost review |
| 9 | apt packages in the backend Dockerfile are not pinned to versions (hadolint DL3008) | `backend/Dockerfile` | A rebuild can pull a different package version | Debian security updates would need manual bumps; the base image is pinned by digest | Next base-image bump |
| 10 | Workflow hygiene from the zizmor scan: `github.head_ref` interpolated in a `run:` step, no `persist-credentials: false`, no job-level `permissions`, no fork guard on the self-hosted `runs-on` | `.github/workflows/pr-checks.yml` (`BRANCH="${{ github.head_ref }}"`) and others (zizmor, 17/12) | None exploitable today: that job has a read-only token and no secrets | `.github/**` changes go through the patch flow (security.md) | Fold into the next `.github` patch. Fix: pass `head_ref` through `env:` |
| 11 | Background tasks receive the request's `db` session (8 `fire_alerts` / `notify_cities` tasks) | routers that queue `fire_alerts` / `notify_cities` | A task can use a session after the request closed it | Works today because `get_db` releases after background tasks | Chunk C of MEH-4715 |
| 12 | Admin outreach city filter treats `%` and `_` as wildcards | `backend/app/routers/admin_outreach.py` (`list_leads`, `.contains()` with no `escape_like`) | A search for `%` or `_` lists every lead. Admin-only, so a wrong list, not a leak | Found by a test, never scheduled | Next change to `admin_outreach.py`; the fix is the `escape_like` + `LIKE_ESCAPE` pattern already in `backend/app/routers/admin.py`. Held by the strict xfail in `tests/test_outreach_prefill_edge_cases.py` |
| 13 | Any admin can block the site owner | `backend/app/routers/admin_extra.py` (`POST /admin/users/{user_id}/block`) | A second admin could lock Sapir out of her own site | Today Sapir is the only admin; the refusal message needs her approved copy. The test cites MEH-2890, which is an unrelated card (secrets scan, Done): no card tracks it | **Before any second admin account exists on prod.** Held by the strict xfail in `tests/test_meh2900_admin_role_endpoint.py` |
| 14 | Rescue-bag cancel and review answer 403 for someone else's order and 404 for a missing one | `tests/test_meh2943_rescue_idor.py` (two strict xfails, MEH-2949) | Tells a signed-in user whether an order id exists. Ids are UUIDs, so they cannot be guessed | Sapir ruled «no behaviour change» when the IDOR fix shipped; MEH-2949 is in Backlog | When MEH-2949 is picked up, or ids stop being UUIDs |

Source audits (17/12): project files `best-practices-audit/` (fastapi,
anthropic-sdk, github-actions, rest).

## Other lists of known gaps (not copied here)

Each of these is already its own register, held by a test or a guard. This
file points to them so nothing is out of sight:

- **Strict xfail tests**: a known bug held by a test that turns red when the
  bug is fixed. `grep -rn "xfail(" tests` (rows 12–14 above are the ones that
  are real product bugs today).
- **Mutation survivors**: `backend/mutation-survivors.txt`, each explained.
- **Weak tests waiting for a rewrite**: `scripts/checks/test-honesty-baseline.txt`
  (only shrinks).
- **What no tool can prove**: the «סיכון שנותר» list in
  `docs/RELEASE_CHECKLIST.md`, section ד׳.
- **Header links that arrive after the first frame**: the `KNOWN` list in
  `frontend/e2e/flows/57-first-frame-controls.spec.ts` (only shrinks).
- **Earlier audits**: `docs/audits/`.

Swept 18/12: `TODO`/`FIXME` in `backend/app` and `frontend` (none real), skipped
tests in `tests/`, `frontend/e2e` and vitest (the E2E skips depend on the
browser, the screen size or seed data, by design).
