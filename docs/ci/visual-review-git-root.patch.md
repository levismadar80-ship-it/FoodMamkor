# Visual review: give the reviewer a git root (MEH-3816 fix, 21/12/2026)

**What broke.** `pr-screenshots.yml` checks out two trees, `ci/` and `app/`,
and nothing at the workspace root. `claude-code-action` runs git in the root
(its git auth setup, restoring `.claude/` from the PR's base, `git diff HEAD`),
so it stopped with «fatal: not in a git directory» before Claude ran. No
`visual-review.json` was written, and `Visual review` went red with
«FileNotFoundError» on every UI PR (#7041, run 50756676345, job 156625867331).

**The change.** One step, before the two existing checkouts: check out the PR
head at the workspace root, `persist-credentials: false`. It must come first,
because `actions/checkout` cleans a non-empty directory; `ci/` and `app/` then
nest inside it. The reviewer's tools stay `Read(./pr-screenshots/**)` and one
`Write`, and the action restores `.claude/` from the base branch itself.

**Apply.** `docs/ci/visual-review-git-root.diff` on this PR's branch. Final file:
`/mnt/project-files/ci/pr-screenshots-git-root.yml`, sha256
`e6201ba065a500a600321ee82b077673891396331a253746742da2be69cb1648`.
Checked: `git apply --check`, YAML parses.

**Verify after.** The next UI PR's run shows no «not in a git directory», and
`pr-screenshots/visual-review.json` is in the artifact.
