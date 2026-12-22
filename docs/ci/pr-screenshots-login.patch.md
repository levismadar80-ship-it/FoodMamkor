# PR screenshots: shoot pages behind login as the demo accounts (MEH-3816, 21/12/2026)

**What broke.** `scripts/ci/pr-screenshots.mjs` opened every page signed out.
A PR that changes `/admin/*` or `/producer/dashboard/*` got shots of the login
screen, the verdict said «ended on /login», and `PR screenshots` (a merge-queue
condition) could never go green for it (#7046, run 50758293850).

**The change.** The script (this PR) signs in as the staging demo account that
sees the page (`/admin` → admin, `/producer/dashboard` → owner, a buyer's own
pages → consumer), one browser context per role, through the local server's
`/api/auth/login`. WebKit does not send the `__Secure-Fgp` cookie to
`http://localhost` (measured 21/12), so an `/api` call without it is fetched
with the cookie by the script and fulfilled. The workflow (this patch) passes
the three `DEMO_*_PASSWORD` secrets to the Capture step only, the same secrets
`e2e.yml` already passes; the visual-review step never sees them. The script
reads them and deletes them from its environment before it imports the PR
head's `_screen-checks.mjs`, and logs in once per role per run. The login
itself goes through the PR's own `next start` proxy, the same trust as
`e2e.yml`, where PR code runs with these secrets (same-repo PRs only: fork
runs get no secrets and `workflow_dispatch` refuses fork PRs).

**Apply.** `docs/ci/pr-screenshots-login.diff`. Final file:
`/mnt/project-files/ci/pr-screenshots-login.yml`, sha256
`5fa1867b5bd5bf29fe36fbb9bf8b045dc6f3335b0fc08c5fb16c945525f8e58d`.
Checked: `git apply --check`, YAML parses. Independent of the git-root patch
(#7045): different hunk.

**Verify after.** This PR's own run (the script comes from the PR merge ref):
a `Screenshot pages: /admin/producers, /producer/dashboard/share` line, and
both shots end on their page, not `/login`.

**Applied.** Web-editor commit da02b7b7694 on this branch (Chrome keeper, 21/12);
the committed file's sha256 matches the prepared one.
