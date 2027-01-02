# Merging moves to another account: handover, 31/12/2026

This branch only carries files and is never merged. Delete it when everything below is in.
From now on the thread that reads this owns merging and the next version (1.5.56). It overrides
two lines of the earlier message to the other account: `next-1/2/3` may now be changed by it, and
finished work is merged by it, not handed back.

Read first: `CLAUDE.md`, `docs/STANDING_RULES.md`, `.claude/rules/ci-and-merge.md`,
`.claude/rules/db.md`, the `merge-train` skill (in `feature/meh-4467-next-1` until it lands).

## State
- Live: 1.5.55 (`main` bf92400208). Staging: 4095b450ef, healthy. 1.5.56 goes live only after a
  new «go merge» from Sapir.
- About 195 open PRs that are not from bots. **No new PR until fewer than 30 are open**, except a
  fix for a red staging, a live fault, or a near date. The three groups below replace most of them:
  a landed group closes its members by itself (`## Members`; the 76 old PRs listed there were
  approved by Sapir for closing).
- No new order features until the pause ends (3/1 to 10/1).

## The three groups, in this order
| | PR / branch | Body | Title |
|---|---|---|---|
| 1 | PR 8696, `feature/meh-4467-next-1`, queued | already on the PR | on the PR |
| 2 | `feature/meh-4467-next-2`, no PR yet, contains 1 | `bodies/bt2.md` | feat: 44 waiting changes and nine branches in one, second of three (MEH-4467) |
| 3 | `feature/meh-4467-next-3`, no PR yet, contains 2 | `bodies/bt3.md` | chore: twelve waiting changes to checks, scripts and documents, third of three (MEH-4467) |

Group 1 on 31/12: the round on e1a1ed7e63 passed everything but one browser test. The home page's
Friday strip (shown only from Thursday evening to Friday noon) cut long business names. Fixed in
`FridayDeliveryStrip.jsx` and pushed; the push starts a new round of about two hours. Read it once.

After group 1 lands, for group 2 (then the same for 3):
1. Look once that staging is healthy (E2E, Deploy) and that the members were closed.
2. `bash scripts/merge-staging.sh` (needs PostgreSQL running and `TEST_DATABASE_URL`, or it
   regenerates only openapi). Merge only; never rebase or force-push.
3. Regenerate what the tests of `test_db_schema_doc`, `test_meh3598_env_map`,
   `test_meh3599_jobs_map`, `test_meh2109_mcp_contract`, `test_meh3594_notifications_map` and
   `test_meh4454_route_access_map` own (their `UPDATE_…=1` variables), the openapi files, the CI
   catalog and `page-dates.mjs --write`. One Alembic head only.
4. `node bodies/misskeys.mjs <worktree>/frontend` (texts used but missing; 6 known false lines).
   The script in the test-quality handover, `fix-style.mjs`, runs here too.
5. `bash scripts/checks/run-all.sh`; `live-site-contract` fails until the PR body is there.
6. `bash scripts/pr/check-body.sh <body> --title "<title>"`, then
   `bash scripts/pr/open-pr.sh … --over-limit "<why>"`, labels `run-e2e` and `merge-queue`.
   Mergify merges. A PR it dropped returns only with a new commit. No merges 01:28-03:00 UTC.
7. A red is fixed at its cause in the lowest group that has it, then merged forward 1 → 2 → 3.

Dates: 8359 (in group 1) must be live before 15/1. 8637 (in group 3) must be on staging before
3/1. Rules that start blocking: 3/1 money review and the tracker, 4/1 whole screen and the Hebrew
judge line, 5/1 silenced places, 6/1 the `Pattern:` line. The Pillow exception in `pr-checks.yml`
ends 5/1; on 31/12 there was no fixed release. Check on 4/1; ask Sapir before extending it.

**Group 2 has 8 failing server tests, reported by another thread on 7f77fe01af (31/12 20:08 Israel),
not fixed and not checked by me. Fix them before opening its PR**, in group 1 if they fail there too:
1. `test_delete_with_everything_attached`, 3 cases: `contact_messages` rows outlive the deleted
   person or business. Privacy: fix the code, or state the reason; never loosen the test.
2. `test_meh3247_shared_image_destroy::test_every_image_column_says_whether_it_shows_people`: the
   list of image columns differs by one (`social_posts.story_image_url` / `users.avatar_url`).
3. `test_meh3350_heartbeat_logging::test_every_heartbeat_slug_is_classified`:
   `held-post-alerts-morning` is listed and no job uses it.
4. `test_meh4210_consent_wording_pinned`: the newsletter consent text changed under the key
   `2026-12-footer-v10`; it needs a new key and a new pin.
5. `test_meh4467_logout_ends_session::test_every_sign_in_ends_the_session_before_it`:
   `update_profile` is not on the list. Check that it does end the earlier session first.
6. `test_order_message_register::test_every_message_about_orders_outside_the_outbox_is_on_the_list`:
   the row `change_notices` in `OUTSIDE` is stale since fc03b9034b.

The same list and that thread's own work: branch `feature/meh-4467-order-texts-handover`.

## After the three groups: branches with no PR
| Branch | Head | Body | Notes |
|---|---|---|---|
| `feature/meh-3080-home-top-nav` | 18961c8444 | `bodies/home-top.md` | New home page top, approved by Sapir. Label `vrt-regen:home`, a review of Header.jsx, conflicts listed in the file |
| `feature/meh-3216-id-check-digit` | 4b52fc3bd4 | `bodies/check-digit.md` | After it, a branch that saves 512345678 as new gets 422: use 512345679 |
| `feature/meh-4467-test-checklist` | b7ae06be7e | branch `feature/meh-4467-test-quality-handover`, `docs/testing/handover-31-12/` | |
| `feature/meh-4467-test-quality-after-trains` | eff89394f1 | same folder | Contains the one above. Only after surprise bags are on in the test site |
| `feature/meh-4467-server-clock-guard` | 6553cdd83c | `bodies/server-clock-guard.md` | Then `bash scripts/checks/real-clock-test-guard.sh`, baseline by hand |
| `feature/meh-4069-review-email-stop` | b77ed7345b | `bodies/pr-body-review-email-stop.md` | Its migration needs a new parent; add the stop to the email of 8404 too |
| `feature/meh-4467-scheduled-update` | d12a89879d | `bodies/pr-body-scheduled-update.md` | Conflicts with 8500; its migration needs a new parent |
| `feature/meh-4467-robot-check-timing` | 9481ad5d5f | `bodies/robot-check-timing.md` | Run `tests/test_meh4456_analytics_events.py` first |
| `feature/meh-4124-ingredient-list` | 6a0bb45f5d | `bodies/ingredient-list.md` | One real business and a review are missing |
| `feature/meh-4467-lint-growth-ahead` | 56b2c6754e | to write | Five commits: which limits waiting PRs will pass together. No review yet |
| `feature/meh-4467-plain-text-without-bleach` | 70b62266be | to write | Waits for two commands on Sapir's PC (`uv remove bleach`, `uv lock --upgrade-package starlette`); then 8501 and 8502 |
| `feature/meh-4467-shared-parts-joined` | ebce9e2550 | after 8465 | Joins 8171 and 8306 |
| `feature/meh-4467-free-orders-line` | 2d444d5eca | to write | Ready for its turn: group 3 reached staging in PR 8720. Outreach skill (`messages.md`, `sheet.md`, the daily cap); staging merged in on 2/1. Its thread reports that it recomputed the hash in `skills-lock.json`; recompute only if that file conflicts (`.claude/scripts/backfill-skill-hashes.sh`) |
| `feature/meh-4467-every-window-handover` | d7165bc29 | in that branch, `docs/testing/handover-31-12-windows/README.md` | Only carries files: a patch, the PR text and the steps. The nightly check that opens every window. Once the three groups are on staging, and before 1.5.56 goes live: it also fixes two arrows beside «קודי איסוף» in the owner's group buys, a fault that groups 1 to 3 bring |

Two more threads are finishing: "Decide on sharing order status" and "Fix all site debts and
inconsistencies". Sapir will bring their branch names separately.

## Open PRs in no group
- Opened since: 8697 8698 8699 8700 8701 8702 8703 8704.
- 8641 (operator name): approved by Sapir 31/12, already in the queue.
- 8639 8592 8552 8502 8501 8499 8379 8340 8272 8271 8267 8252 8250 8248 8237 8233, bots 7025 7022.
  8340 deletes three columns: last, alone, and released only after that night's «Backup OK».
- `merge-queue` was taken off some before the release; put it back only once the PR is synced and green.
- Maybe already in staging, judge before closing: 8109 8086 8085 8053 8045 8041 8036 8031. Not judged:
  8194 8193 8188 8186 8184 8173 8171 8170 8160 8154 8139 8133 8128 8126 8120 8114 8107 8104 8098
  8024 8015 7997 7995 7994 7993 7992 7983 8232.
- 8443: only the version without the legal documents, whose replacement is 8453.

## Waits for Sapir
Pictures of 8235 and 8465; 8397 (loosens a check); 8277; 8222; the guardrail line of 8306; order
features 8173 8279 8427 8444 (paused); BrowserStack details in GitHub (`BROWSERSTACK_USERNAME`,
`BROWSERSTACK_ACCESS_KEY`), then run `iphone-real-device.yml` with `what=order`; CodeQL alert 98;
tags 1.5.51 to 1.5.55; the locked files (bleach, mypy, mutation).

## Owed after release 1.5.55
- Read the post-deploy run 52950022803 once.
- A docs-only PR: CHANGELOG and HANDOFF for 1.5.55 (`bodies/changelog-from-train2.patch`), the
  BrowserStack row in ACCESS.md. Roll back only to 1f491093e3 or later, never to 1.5.50 or earlier.
- After 8623 lands: its demo data on staging (a guarded step), then its second PR.
- After 8612 lands: close issue 8593; after its first green night close 8322, 8037 and 7758.
- 8640 owes a line in «מה חדש».
- Billing stays off. Before it is ever turned on, the money review left open: lowering a charge by
  hand and then cancelling credits twice; the daily close runs without the billing lock; a bill
  stays paid after part of its payment is reversed; the 409 text about a stale holiday is wrong.
- Dependabot reports 7 vulnerabilities, 1 of them high.

## Lessons that cost time
- Labels: a manual full E2E run on staging that ends red turns «Staging health» red for every PR.
- Migrations meet only when joined: check `alembic heads` after each member.
- Counters (lint, file size, skipped tests) pass alone and fail together: `scripts/pr/next-prs.py`.
- A body fix is a PATCH and starts a new run; a rerun reads the old body.
- Tests that break when Israel's midnight passes during a run: fix the clock in the test, never retry.
- Known flaky: spec 68 (jump of 51px), `41-not-found` in WebKit, `46-owner-invite`,
  `dashboard-edit:450` (MEH-4883).

## Not checked
Groups 2 and 3 never ran the full CI. Server tests were not run with the clock in 2027; the site's
were (7,372 passed with the date moved six days).
