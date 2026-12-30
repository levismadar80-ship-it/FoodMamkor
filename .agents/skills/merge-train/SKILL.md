---
name: merge-train
description: "Land PRs on staging: queue the clean ones, join only conflicting ones, watch staging, release. Use for «תמזג», «רכבת», or a red staging. For CONFLICT markers: resolve-conflicts."
---

# Merge train

The rules are in `.claude/rules/ci-and-merge.md`, and they win over this file.
This is the order of work, and what went wrong before.

**The default is no train** (Sapir, 29/12/2026): each PR is small and goes into the
queue alone, as soon as it is ready. A joined branch is the exception, only for PRs
that conflict with each other, about 10 at most. A PR that conflicts with nothing
never waits for one. Joining 100 PRs on 28/12 cost a night of conflicts and
failures that no one PR had alone.

## 0. Before anything
1. Is staging green? `python3 scripts/ci/staging_health.py decide`, and look for an
   open issue with the label `ci-alert`. Red: go to step 6 first; nothing else merges.
2. Does another session merge? Read the project's memory and its threads. One
   session merges; the others hand their PRs over.
3. Which releases and holds are open? `do-not-merge` is Sapir's to clear, and
   staging → main waits for her word.

## What holds the queue: look before Sapir asks
On 30/12/2026 Sapir asked three times what holds the PRs, and each answer was there to
be read hours before. So at the start, and at every wait, read these three and fix the
cause, not the case:

1. **One file in many `CONFLICT PAIR` lines.** Do not settle it pair by pair: ask why
   every PR changes it. A generated report built from the whole code should not be
   committed at all (`action-map.md`: 17 of 28 pairs). That fix goes in first.
2. **Checks that wait for a machine.** Count the runs: `gh api
   "repos/<owner>/<repo>/actions/runs?status=queued&per_page=1" --jq .total_count`, and
   `in_progress`. Many waiting: ask the threads to push once, at the end, and hold
   what is not next in the order. An update of ten branches at once makes it worse.
3. **A PR that starts its checks over.** Write the whole body, the `Visual review
   answer` lines and the labels before it is marked ready. A later edit replaces a run
   that still waits, and the PR goes to the end of the line.

4. **A finished PR lies outside the queue.** A red staging puts every waiting PR out,
   and none returns when it turns green. `next-prs.py` names them `BRING BACK`: a new
   commit each (`update-branch`), a few at a time while machines are short. The label
   alone does nothing (30/12: sixteen PRs, two hours).

A new kind of delay gets its line here on the day it is found.

## 1. One snapshot, every PR in one bucket
`gh api "repos/<owner>/<repo>/pulls?state=open&per_page=100&page=N"`, until a page
is empty (page 2 was missed once). Then each PR goes into exactly one bucket
(`python3 scripts/pr/next-prs.py` gives a first sort; you judge what it can't read):

| Bucket | What to do |
|---|---|
| clean: ready, reviewed, merges into `origin/staging` (`git merge-tree --write-tree`) | step 2 |
| conflicts with another open PR | step 3 |
| conflicts with staging only | merge staging into it, then step 2 |
| red on its own | read that one job's log, fix the cause, then step 2 |
| waits for a person: `do-not-merge`, a RED-tier PR with no reviewer, a file Claude may not edit | leave out, one line why |
| draft of a session that is still working | leave; do not push to its branch |
| nothing left in it: `scripts/pr/landed-check.py` plus the full original scope found in staging | close, with that evidence (rule 26). Never close unfinished work |

Land the clean ones before starting on red or conflicting ones.

## The order: settled before any label
Sapir, 30/12/2026: always put PRs in the right order. The queue takes them by the
hour of the label, so the order is made by who gets the label when. `next-prs.py`
prints `MIGRATION CLASH` and `CONFLICT PAIR` lines; none may be left between two
labelled PRs.

1. What fixes a red staging, then security and anything with a date.
2. A PR that others stand on, before them.
3. Migrations one at a time, in one written chain: «A → B → C». The next gets its
   label only after the last one is on staging, with `down_revision` set to it. Two on
   one parent are each green alone, and failed a batch of ten on 30/12.
4. Of two that conflict: first the one others wait for, then the one with fewer
   checks left, then the smaller. The other loses its label until that lands, then
   merges staging once. Three or more in one knot: step 3 below.
5. The rest, by age.

Write the chain and the held PRs in the `send_later` text, and tell each thread its
place and what it waits for. A thread with a new migration asks for a place first.
While PRs wait, a thread pushes once, when finished: each push stands in the same
line for machines as the batch (30/12: a batch waited 35 minutes for one).

## 2. Clean PRs: straight to the queue
- The `merge-queue` label, last, after the evidence of rule 38. Dated and security
  PRs first. Mergify tests them together and splits a red batch.
- Write the body and every label once, before marking ready. Each later edit of a
  label or body restarts checks. Never edit a `mergify/merge-queue/*` draft's body.
- A PR can leave the queue without a word (a label change, a cancelled or red
  `Staging health`). It returns with a new head: update its branch with staging.
- A PR that changes how an existing part is drawn: before the label, search `frontend/e2e`
  for every class, id and testid its diff removes, and fix the spec in the same PR. On
  30/12 a link lost its `font-mono`, one spec still looked for it, and a batch of seven fell.
- A batch is running and one of its checks is red: read it now. Fix it on the PR at
  fault and push; that PR leaves, and the others are tested again without it.
- GitHub sends no event when staging moves into a conflict with a PR. Read
  `mergeable` again after each landing.

## 3. Only PRs that conflict with each other: one joined branch, about 10 at most
More than that: two branches, one after the other.

**Join**
- Branch `feature/meh-<N>-merge-train-<number>` from `origin/staging`; merge each head.
  On a conflict keep what both sides meant (`resolve-conflicts`). When you can't
  tell, leave that PR out and say so.
- First make sure each member passed the browser tests on its own. A failure found
  after joining 50 PRs takes hours to trace to its owner.
- Alembic: one chain, one head. Never edit a revision that already ran on staging.
- Generated files are regenerated, not merged by hand: openapi, the API schemas,
  `docs/DB_SCHEMA.md`, `docs/CI_CATALOG.md`, shared constants, skill hashes.
- Open the PR at once, as a stacked PR without `merge-queue` when it waits for
  another train: its checks then run in the meantime.

**Check before the push**
- All guards: `bash scripts/checks/run-all.sh`, in the background. Then the full pytest
  and vitest, never two pytest runs on one database.
- Look for conflict markers, and that every frontend file still parses.
- Joins break lists of «every field / route / event has a row», tests that read a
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

## 4. Wait without polling
- `subscribe_pr_activity` on the PR, `send_later` for the time the run should end, then
  do the next bullet before you end the turn. No sleep loop, no repeated status reads.
- **At the start of every wait and after every landing, look for more work, without
  being asked:** run `python3 scripts/pr/next-prs.py` once, and write it into the text of
  the `send_later`. QUEUE NOW goes to the queue. NOT QUEUED YET and STAGING RED: the label
  is there or can be, the queue is not (#8337 left it when staging went red). FIX CONFLICT and FIX RED are fixed while
  you wait, one at a time, when their files don't meet the train's. Then ask the other
  threads (or the coordinator) what is ready, and tell them the branch to start from.
  What can't make this release gets one line why. On 29/12 two finished PRs lay outside
  the queue for half a morning, until Sapir asked what else could move.
- A clean local merge is not proof: git here settles `docs/CHANGELOG.md` by itself and
  GitHub does not. Its «merge conflict» is fixed by merging staging here and pushing.
- Read a failure only when its run has finished. Half a run points at the wrong thing.
- The same check fails twice with the same error after a fix: stop, and look for
  the cause another way. A third guess is not a plan.

## 5. After every landing: watch it until staging answers
1. The moment a PR lands, `send_later` for about 35 minutes: the full
   browser run AND the `Deploy` run on staging. They fail apart: on 29/12 Deploy's
   probe was red while the browser tests still ran, and a comment pointed it out.
2. Both green: update the waiting branches, run `next-prs.py` again and go on.
3. Red: step 6, now, without waiting for anyone to ask.
4. Check that the members were closed, and tell the threads that wait for this landing.

On 29/12/2026 staging was red for hours while a merge session prepared the next
train; Sapir was the one who asked. The issues «CI alert: Staging E2E failed»
and «CI alert: Staging Deploy failed» open by themselves, but they only tell: this
session fixes.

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
3. One small PR with `fixes-staging-red`, and that label on its Mergify draft too.
4. After it lands, step 5 again. It is fixed when staging's run is green.

Not a fix: a skip, more retries, a longer timeout, a raised baseline, cancelling
the run. Cancel only runs of replaced commits and of closed PRs.

## 7. Release
[docs/RELEASE_CHECKLIST.md](../../../docs/RELEASE_CHECKLIST.md). Tell Sapir what is in the version first.
After it: one look at the live site, and tell the threads that waited for it.

## 8. Report once
Merged, left out with one line why each, decisions taken alone and how to undo
them, and what waits for Sapir.

## Traps on this machine
- A new worktree needs `node_modules` (hard links from another one) and
  `frontend/lib/generated`. Stop your own old local server before browser tests, or
  they test the old site.
- Never `ruff format` or `ruff --fix` on `tests/` or `scripts/`: it rewrites hundreds of files.
- After a push, `git ls-tree -r HEAD | wc -l` should be close to staging's number.
