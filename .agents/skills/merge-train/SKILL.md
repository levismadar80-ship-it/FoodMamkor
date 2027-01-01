---
name: merge-train
description: "Land PRs on staging: queue the clean ones, join only conflicting ones, watch staging, release. Use for 'תמזג', 'רכבת', or a red staging. For CONFLICT markers: resolve-conflicts."
---

# Merge train

The rules are in `.claude/rules/ci-and-merge.md`, and they win over this file.
This is the order of work, and what went wrong before.

**The default is no train** (Sapir, 29/12/2026): each PR is small and goes into the
queue alone, as soon as it is ready. A joined branch is the exception, for three or
more PRs that conflict with each other, about 10 at most. Joining 100 PRs on 28/12
cost a night of conflicts and failures that no one PR had alone.

**Who does what.** Each thread queues its own finished PR and pushes to its own
branch. One session keeps the order, joins the conflicting PRs, watches staging,
fixes a red one and prepares the version. It pushes to another thread's branch only
when that thread is closed or handed the PR over.

## 0. Before anything
1. Is staging green? `python3 scripts/ci/staging_health.py decide`, and look for an
   open issue with the label `ci-alert`. Red: step 6 first; nothing else merges.
2. Does another session keep the order? Read the project's memory and its threads.
3. Which releases and holds are open? `do-not-merge` is Sapir's to clear, and
   staging → main waits for her word.

## 1. One snapshot, every PR in one bucket
Run `python3 scripts/pr/next-prs.py`. It reads every page of open PRs, asks GitHub
about conflicts, and names each PR's bucket. You judge what it can't read.

| It prints | What to do |
|---|---|
| `QUEUE NOW` | step 3 |
| `BRING BACK`: only a red staging put it out | a new commit: `gh api -X PUT "repos/<owner>/<repo>/pulls/<n>/update-branch"`. A few at a time. The label alone does nothing |
| `NOT QUEUED YET`: labelled and green, not taken | read its `Mergify Merge Queue` check for the reason |
| `STAGING RED` | step 6, then run the script again |
| `FIX CONFLICT`: conflicts with staging | merge staging into it, then step 3 |
| `FIX RED` | read that one job's log, fix the cause, then step 3 |
| `CHECKS RUNNING`, `IN QUEUE`, `DRAFT` | leave it |
| `ASK GITHUB AGAIN` | run the script again in a minute |
| `HELD`, `do-not-merge` | leave it out, one line why |
| `HELD`, left the queue | read its `Mergify Merge Queue` check, fix that, then step 3 |
| `CONFLICT PAIR`, `MIGRATION CLASH` | step 2 |

The script does not see these, so look: a RED-tier PR with no reviewer yet, or one that
needs a file Claude may not edit. Leave it out, one line why.

A PR with nothing left in it: `scripts/pr/landed-check.py`, plus its full original
scope found in staging, then close it with that evidence (rule 26). Never close
unfinished work.

Queue the ready ones before you start on red or conflicting ones.

## 2. The order: settled before any label
Sapir, 30/12/2026: always put PRs in the right order. The queue takes a PR when it is
labelled and its checks are green, first come first served, so you make the order by
who gets the label when. No `CONFLICT PAIR` or `MIGRATION CLASH` may be left between
two labelled PRs.

1. What fixes a red staging, then security, then anything with a date.
2. A PR that others stand on, before them.
3. Migrations one at a time, in one written chain: "A → B → C". The next gets its
   label only after the last one is on staging, with `down_revision` set to it. Two on
   one parent are each green alone, and failed a batch of ten on 30/12.
4. Two that conflict: first the one others wait for, then the one with fewer checks
   left, then the smaller. The other loses its label until that lands, then merges
   staging once. Three or more in one knot: step 4.
5. The rest, by age.

Write the chain and the held PRs in the `send_later` text, and tell each thread its
place and what it waits for. A thread with a new migration asks for a place first.

## 3. A ready PR: into the queue
1. **Finish first, label after.** All the evidence of rule 38 that can exist before the
   checks is done, the reviewer included. Then the whole body, the `Visual review
   answer` lines and every label, `merge-queue` too, go on while it is still a draft,
   and it is marked ready once (`scripts/pr/open-pr.sh` does this in one command). A
   PR that still waits for something gets every label but `merge-queue`.
2. After that, no edits of the body or labels unless a check asks for one: each edit
   starts checks again. Never edit the body of a `mergify/merge-queue/*` draft.
3. A PR that changes how an existing part is drawn: before the label, search
   `frontend/e2e` for every class, id and testid its diff removes, and fix the spec in
   the same PR. On 30/12 a link lost its `font-mono`, one spec still looked for it, and
   a batch fell.
4. Mergify tests the waiting PRs together and splits a red batch. When one job of a
   running batch **finishes** red, read its log then: push the fix to the PR at fault.
   It leaves, and the others are tested again without it. A job that still runs says
   nothing yet.
5. A red job where no test ran, only the network to GitHub failed: no PR is at fault.
   See that the split did not put an innocent PR out.
6. GitHub sends no event when a landing puts a PR in conflict. Run `next-prs.py` after
   each one.

Nothing merges between 01:28 and 03:00 UTC: the nightly tests read staging then.

## 4. Three or more in one knot: one joined branch
About 10 PRs at most. More than that: two branches, one after the other.

**Join**
- Branch `feature/meh-<N>-merge-train-<number>` from `origin/staging`; merge each head.
- Conflicts: the table in `resolve-conflicts` for docs, tests and lock files. Where it
  says STOP because the conflict is in code, read both PRs and keep what both sides
  meant. When you can't tell, leave that PR out and say so.
- First make sure each member passed the browser tests on its own (`run-e2e`). A
  failure found after joining 50 PRs takes hours to trace to its owner.
- Alembic: one chain, one head. Never edit a revision that already ran on staging.
- Generated files are regenerated, not merged by hand: openapi, the API schemas,
  `docs/DB_SCHEMA.md`, `docs/CI_CATALOG.md`, shared constants, skill hashes.
- When it waits for another train, open it at once as a stacked PR without
  `merge-queue`: its checks then run in the meantime.

**Check before the push**
- All guards: `bash scripts/checks/run-all.sh`, in the background. Then the full pytest
  and vitest, never two pytest runs on one database.
- Look for conflict markers, and that every frontend file still parses.
- Joins break lists of "every field / route / event has a row", tests that read a
  source file whose part moved, e2e literals of changed Hebrew, and size budgets.
- Page weight adds up from many small PRs. Build staging and the branch, compare,
  and make what opens on a tap load on the tap. Never raise a baseline to pass.
- A new picture baseline is a candidate: find out why it changed and open the image.
- More than 50 commits: squash onto the right base with an ordinary commit.
- Compare each member's head with the commit you took. A member that moved is
  taken again.

**Body**
- `## Members`: `python scripts/pr/close-train-members.py --list <pr>@<commit>`. CI
  closes the members whose head did not move.
- `Skills:` names `merge-train`; `train-members-guard.sh` fails a train without it.
- The rest of the evidence lines: `bash scripts/pr/check-body.sh <file> --title …`.

## 5. While you wait, and after every landing
**Waiting is not polling.** `subscribe_pr_activity` on the PR, and `send_later` for the
time the run should end. No sleep loop, no repeated status reads.

**After a landing**
1. `send_later` for about 35 minutes: the browser run AND the `Deploy` run on staging.
   They fail apart: on 29/12 Deploy's probe was red while the browser tests still ran.
2. Both green: run `next-prs.py`, and check that a train's members were closed. Tell
   the threads that waited for this landing. Update only the branches that conflict or
   were put out, a few at a time: ten updates at once fill the machines.
3. Red: step 6, now, without waiting for anyone to ask. The issues "CI alert: Staging
   E2E failed" and "CI alert: Staging Deploy failed" open by themselves, but they only
   tell: this session fixes. On 29/12 Sapir was the one who asked.

**At the start of every wait, look for more work, without being asked.** Run
`next-prs.py` once and write what it says into the `send_later` text. Fix a conflict or
a red one while you wait, one at a time, when its files don't meet the train's. Ask the
other threads what is ready. What can't make this release gets one line why.

**Then look for what holds the queue, and fix the cause, not the case.** Sapir asked
this three times on 30/12, and the answer was there to be read each time:
- One file in many `CONFLICT PAIR` lines. Ask why every PR changes it. A report
  generated from the whole code should not be committed at all (`action-map.md`: 17 of
  28 pairs). That fix goes in first.
- Checks that wait for a machine. `gh api
  "repos/<owner>/<repo>/actions/runs?status=queued&per_page=1" --jq .total_count`, and
  the same with `in_progress`. Many waiting: ask the threads to push once, when
  finished, and hold what is not next in the order.
- A PR that starts its checks over, because its body or labels were edited (step 3).
- A finished PR outside the queue (`BRING BACK`). Sixteen lay there for two hours.

A new kind of delay gets its line here on the day it is found.

## 6. Staging is red
1. The failing test's own log, and the staging server's log for the same minute.
   Both, before any change. On 29/12 a first fix changed the test's words by guess
   and did not hold; the server's log showed an outside service out of quota.
2. Which kind is it?
   - A landing broke it: fix it, or take that landing back in a PR.
   - The test asks a real outside service: give the answer in the test (`page.route`).
   - The server was full or slow (503, many runs at once): Railway's numbers first.
     A Railway restart needs Sapir's word.
   - One route of the Deploy probe answered 502 and the server's log has no such
     request (its neighbours are there): it was lost before the server. Run the failed
     job again once; a second time is a real fault.
   - It passed on retry: fix it at the root the same day (`testing.md`).
3. One small PR with the label `fixes-staging-red`. Its Mergify draft takes the label
   from it, as long as every PR in that batch has it.
4. After it lands, step 5 again. It is fixed when staging's run is green.

Not a fix: a skip, more retries, a longer timeout, a raised baseline, cancelling
the run. Cancel only runs of replaced commits and of closed PRs. The same check fails
twice with the same error after a fix: stop, and look for the cause another way. A
third guess is not a plan.

## 7. Release
[docs/RELEASE_CHECKLIST.md](../../../docs/RELEASE_CHECKLIST.md). Tell Sapir what is in the version first.
After it: one look at the live site, and tell the threads that waited for it.

## 8. Report once
Merged, left out with one line why each, decisions taken alone and how to undo
them, and what waits for Sapir.

## Traps on this machine
- A plain `git merge-tree` hides conflicts: git here settles some files by itself
  (`.gitattributes`) and GitHub does not. `next-prs.py` compares the way GitHub does.
- A new worktree needs `node_modules` (hard links from another one) and
  `frontend/lib/generated`. Stop your own old local server before browser tests, or
  they test the old site.
- Never `ruff format` or `ruff --fix` on `tests/` or `scripts/`: it rewrites hundreds of files.
- After a push, `git ls-tree -r HEAD | wc -l` should be close to staging's number.
