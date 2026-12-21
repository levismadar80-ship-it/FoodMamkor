# Visual review: a Claude that did not write the code reads the PR screenshots (MEH-3816 follow-up)

State: applied in d0ffc8f (sha256 verified 20/12/2026). Prepared 20/12/2026 on `feature/meh-3816-unchecked-screens-guard`;
the Chrome keeper commits it to that branch through the GitHub web editor, and
the session that wrote it checks the committed file against the SHA-256 below.
`.mergify.yml` on the same branch already requires the `Visual review` status,
so the branch must not merge before this patch is on it.

Diff: [visual-review.diff](./visual-review.diff) against
`.github/workflows/pr-screenshots.yml` at staging `253733d`.
Resulting file SHA-256: `410635f09023e5b145a9336907c90b4e15a8787de1c4c94dfc7343ad347fd6e7`
(copy in the project files, `ci-patches/visual-review/pr-screenshots.yml`).

## Why

PR #6413 (map picked card, 15/12) merged with a phone screenshot that showed
the broken heart/WhatsApp row. Only its author looked at it, `screenshot-review`
did not run, and its body said phone preview evidence was still pending. Every
test passed, because every element was there and worked. Chromatic and Percy
gate a merge on a person accepting each visual change; this repo has no such
person, so a model that did not write the code takes that seat, and its
findings block until fixed or answered.

## What the patch changes

1. `permissions`: `id-token: write` (claude-code-action, as in `claude-review.yml`).
2. The labelled backfill skips only when both `PR screenshots` and
   `Visual review` are green on the head, so re-adding `merge-queue` re-runs
   the review after a `Visual review answer:` line was added.
3. After the capture: `scripts/ci/visual-review.py brief` writes the brief,
   then `anthropics/claude-code-action` (same pinned SHA as `claude-review.yml`,
   `claude-sonnet-5-5`, Read limited to `./pr-screenshots/**` and Write to the
   answer file only (no Bash, Glob, Grep or web), existing secret
   `CLAUDE_CODE_OAUTH_TOKEN`, no new secret) reads every shot and writes
   `pr-screenshots/visual-review.json`. `continue-on-error`: no answer is a red
   status, posted by the last step.
4. Last step: `visual-review.py verdict` → commit status `Visual review` on the
   head (green at once for a PR with no UI file) and one PR comment with the
   findings.

## Checks run

- `git apply --check docs/ci/visual-review.diff` on staging `253733d`: clean.
- YAML parses; `bash -n` on every `run:` block: clean.
- `python3 -I scripts/ci/visual-review.py --self-test`: 13 cases.
- Pilot: a Sonnet subagent given the brief for two real cart-page screenshots
  (390 and 1280) read both and wrote 7 concrete findings in valid JSON; the
  verdict turned them into a red status and a comment.

## Risk

Open PRs from before this patch have no `Visual review` status and will not
queue. Re-adding the `merge-queue` label runs the job for them (the backfill
goes ahead unless both statuses are already green).

If `CLAUDE_CODE_OAUTH_TOKEN` is expired or over its spend limit (seen 05/08,
`claude-review.yml` notes), every UI PR gets a red `Visual review` and stops at
the queue. That is the intended direction (fail closed); the fix is renewing
the token, not loosening the condition.
