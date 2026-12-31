# What is left of the debts task (MEH-4467), 31/12/2026

This branch only carries files and is never merged. Delete it when everything below is in.
Merging belongs to the account that reads `docs/merge-handover-31-12/README.md`
(branch `feature/meh-4467-merge-handover`); this is one more row for its list.

## Already in the three groups
8503 (at debe85c8b3) is in group 1, 8492 (at 5f5a8e5fda) in group 2. 8503 replaced 8379: close
8379 together with it.

## 1. A branch that is ready
| Branch | Body | Note |
|---|---|---|
| `feature/meh-4467-gallery-video-photos` | `bodies/gallery-video-photos.md` | One screen file and its test, cut from staging 4095b450ef. A trial merge with group 3 has no conflict. Any time after group 1 |

## 2. Work a script writes again (after group 3, one PR each, in this order)
Never merge a script's output by hand: cut a fresh branch and run it again. All of it was last run
on 29/12, on older code, so a script may stop at a place that changed. It says where; fix the script.

| | What | How | Body |
|---|---|---|---|
| a | Server: typed models, functions out of route files, repeated columns, market values, `type: ignore` 1,320 to 7 | clean tree, own Postgres in `TEST_DATABASE_URL`, `bash server/chain.sh` (4 commits), then `git am -3` of `patches/000*.patch` | `bodies/server-debt.md`, two FILL lines |
| b | Server: the last 31 imports in the wrong direction, to 0 | after (a): `bash server-last-imports/run.sh` | `bodies/server-last-imports.md` |
| c | Site: test style, repeated names, similar code | `site/HANDOFF.md`, part 1 | `bodies/site-scripts.md` |
| d | Documents nothing points to | `site/HANDOFF.md`, part 2 | `site/pr-docs-body.md` |

Expected conflicts in (a): `billing_notice.py` (keep both `billing_mail.left(notice)` and
`return notice`) and `clone-baseline.txt`. `docs/release/action-map.md` is gone from the repo:
drop that part of patch 0003. (a) needs a money review and a security review of the final diff,
and the migration check of CI: the models change, the database must not.
A test for (a): `patches/test_slow_patterns.py.txt`, as `tests/test_slow_patterns.py`.

## 3. By hand, one file at a time, no date
1. Skipped tests and tests that read the real clock: the other account's test-quality branches first.
2. Planted faults no test catches, in the money files: 453 on 29/12, measured with a list of test
   files (`backend/pyproject.toml`, closed to threads) that lacks the billing tests. Sapir adds them
   to the list first; only then is the number real.
3. Complex functions: OrderSheet, Input, HomeProducersGrid, RescueList, EventsClient, punch-card.
   Files over 1,200 lines, the most changed first.
4. Seven pairs of similar site code: three edit cards that need one saving hook, a file-upload
   button written in about 20 places, an in-row confirm in the settings.
5. A business's own rescue routes answer 403, not 404, for a stranger's order id (a random id,
   nothing else shows). One rule for every order kind, with one contract test.
6. Circular imports between server `schemas` and `services`.
7. Missing file headers, only where one says something the code does not.

## Decided: no change
- The second database connection of jobs that send mail: measured, there is room.
- Fixed waits in site code: all 115 were read on 28/12. Those that hid an order problem were fixed;
  the rest are real delays.

## Waits for Sapir
Charging stays off. Deleting the old delivery-cities column. Files closed to threads: Starlette
1.11.0 to 1.11.2 in `uv.lock`, the mypy and mutation lists in `backend/pyproject.toml`.
