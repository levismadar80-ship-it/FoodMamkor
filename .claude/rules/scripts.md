# Scripts for recurring steps — run the script, not the steps

A step a thread does again and again (open a PR, read CI, run the tests a change touches, sync with staging) has a
script here, and a thread runs it instead of the hand steps. Sapir, 16/12/2026: «למה אתה לא משתמש בסקריפט כדי לקצר תהליכים?»

Why: every hand step is a tool call whose output the model reads in full. A script does the same work in one call and prints only what matters (a failure, a count, a link). See code.claude.com/docs/en/best-practices.

## The index

| Step | Script | What it prints |
|---|---|---|
| Read a PR's CI | `bash scripts/ci/pr-ci-summary.sh <pr>` | one line of counts, each failed check with up to 25 error lines from its log, NOTE lines for older failed runs; exit 0 green, 1 failed, 2 running or cancelled, 3 could not read all checks |
| Before closing a PR without merging it | `python scripts/pr/landed-check.py <pr> [<pr> …]` | per PR: REMAINING MATCH or REMAINING CARRIED #N (current merge-base-relative postimages only), or REVIEW NEEDED; exit 2 for matches requiring review, 1 if any result is inconclusive or errored. No verdict authorizes closure |
| Prove a bug fix: does its test fail without it, and where else does the same bug live (rule 50) | `python scripts/pr/fix-proof.py [--commit <sha>]`; `python scripts/pr/variant-hunt.py '<regex>' [--without '<regex>'] [--commit <sha>]` | the `Fix proof:` line for the PR body: PROVEN, NOT PROVEN or UNMEASURED, with the first failing test; your checkout is not touched. The `Siblings:` line: every place left with the same shape, after checking the search sees the bug you fixed |
| Check the PR body before opening the PR or editing its body | `bash scripts/pr/check-body.sh <body-file> [--title t] [--labels a,b]` | PASS / FAIL per guard that reads the body (Skills, Big sites, Reviewer, Closes…), with the guard's own message; ~5 s |
| Everything CI would fail on, before a push | `bash scripts/prepush.sh [--body <file>]` | PASS / FAIL for guards, related tests, API contract, types of `// @ts-check` files and (with `--body`) the body guards, in parallel; only a failing step's last lines |
| Release staging to main (Sapir merges) | `python scripts/release/release.py prepare` then, after her merge, `… finish`; `python scripts/release/reliability.py` before (`budget`, `vitals`) it; after it `scripts/release/release_check.py` runs hourly from `release-check.yml` (`--dry-run`; by hand `reliability.py after`) | the next version, release notes grouped from the merged PRs, the rollback target (production's Vercel and Railway deployments); opens the draft release PR; `finish` tags, publishes the GitHub Release and opens the back-merge PR (MEH-4762); one verdict line on the error budget, and on errors and speed against the release before ([docs/SLO.md](../../docs/SLO.md)) |
| See where code quality is heading (runs monthly in CI); which random request crashes the server, and what a scanner sees on the live site (both weekly in CI) | `python3 scripts/ops/quality_report.py [--days 30]`; `TEST_DATABASE_URL=… bash scripts/ops/api_fuzz.sh`; `python3 scripts/ops/passive_scan.py` | sizes, complexity, test files and their share, copied and dead code, lint debt and coverage floors against N days ago, the big files that change most, and test files that repeat each other (MEH-4467); each route that crashed twice; findings not in `passive_scan_accepted.tsv` (exit 2 = no verdict) |
| Set up a new page's paperwork | `python scripts/scaffold/new-page.py <route> "<what>" --section "<FEATURES heading>" [--feature <slug>] [--area <area>]` | the route row in `docs/FEATURES.md`, the route in the feature doc, its «not checked» row in `docs/checks/rows/`, and the PR body lines a new page needs |
| Run the tests a change can affect | `python scripts/test_related.py` | the vitest / pytest run for the changed files only (testing.md, MEH-4453) |
| Open a PR (draft, full body and labels, then ready once; workflow rule 46) | `bash scripts/pr/open-pr.sh --title <t> --body-file <f> [--base staging] [--label <l>]… [--keep-draft]` | the PR number and URL; on a re-run «already open as #N», only the labels still missing, «already ready»; refuses if the branch on origin is not HEAD. Subscribes to nothing |
| Run a long pytest set in chunks that survive a container reset | `bash scripts/test-chunks.sh (--related \| --list <file>) [--size N] [--out <dir>]` | one summary line per chunk, «already done» for chunks with a `.done` file; exit 1 if a test failed, 3 if the DB is not answering or a chunk printed no pytest summary |
| Sync the branch with staging before a push | `bash scripts/merge-staging.sh` | the merge, with message JSON and `openapi.json` conflicts settled (workflow rule 25) |
| Check the Skills: line names the skills `.claude/required-skills.json` needs for the changed files | `bash scripts/checks/required-skills-guard.sh` (`--self-test`) | OK, or a warning naming the missing skills; warn only, the CI Visual review runs their checks (MEH-3816) |
| Run every repo guard locally | `bash scripts/checks/run-all.sh` | each guard's verdict, the same as CI's «Repo guards» |
| Check the frontend calls real routes | `python scripts/check_api_contract.py` | mismatches and orphans (testing.md) |
| Change the same thing in more than 5 files (`script-first-guard.sh` warns when the PR body names no script) | a codemod in `scripts/codemods/`; for the word «חנות» (ADR-049): `python scripts/checks/owner_word.py list`, `prepare <word> <out.tsv>`, read it, `apply <in.tsv>` | the files changed and the ones it could not change (STANDING_RULES, PR #6658) |
| Move a mocked spec from the fake token to a real demo session | `node scripts/codemods/real-session.mjs [--dry] <spec>…` | changed / skipped per token line, role read from the spec's auth/me stub (MEH-4707) |
| Draw the map background again (new look, or old roads and names) | `scripts/map-tiles/` (`render.mjs`, `seams.mjs`, `pack.mjs`; steps in its README) | progress per worker, pixels that differ where two drawings meet, the packs to upload and their size (MEH-953) |
| See how much explaining text each screen shows before a tap; find lines over 75 characters on a computer; hear a page as a blind visitor does | `node scripts/qa/text-sweep.mjs --role owner [--base URL]`; `node scripts/qa/line-length.mjs` (same flags, `--routes FILE`); `bash scripts/qa/screen-reader/listen.sh <url> [headings] [tabs]` | screens ranked by visible words of explanation, and the lines shown on many screens (COPY_STYLE.md §9); pages with a line too long (DESIGN.md «Line length»); every phrase a real screen reader says, in order |
| Take our own screens again for the guides, /join and /join/orders, or check our links to other sites | from `frontend/`: `node e2e/marketing/site-pictures.mjs [--check] [--only edit-bio]`, `node e2e/marketing/join-screenshots.mjs [--clips]`; `bash scripts/ops/open-pictures-pr.sh <report>` opens the PR; links: `python3 scripts/ops/outside_links.py` (MEH-4407) | per picture: same, changed or failed; per link: OPEN, BROKEN or NOT CHECKED (a sandbox reaches few) |
| See which skills merged PRs ran, and which repo skills none named | `python scripts/skills/usage_report.py [--days N]`; after changing a skill description `python3 scripts/skills/pick_check.py` | each skill named on `Skills:` lines with its count, then the repo skills no PR named (MEH-4731); hits per run on 28 tasks (10 from past PRs), base against yours |
| See what was checked on the site and what was not, or record a check; check that one page sweep covered every route | `python scripts/ops/check_tracker.py report [--runs]`; `… mark "<item>" <check> passed\|found --evidence <link> --commit <sha>`; `… add <area> page\|state\|site "<item>" <check>`; the sweep: `node scripts/qa/sweep-coverage.mjs <list>` | counts, what failed or expired, the next 10 to check, a table per area ([docs/checks/README.md](../../docs/checks/README.md)); routes with no URL and no skip reason |
| Try a changed review brief, checklist or model on past PRs and screenshots with a known answer | `python3 scripts/evals/reviewer_eval.py prepare <new dir> code` (or `visual`, a set, ids), then `answers` | one folder with a `brief.md` per case; steps and last result in [docs/evals/reviewer.md](../../docs/evals/reviewer.md) |
| Check a business's photos before they go on a page (bars of a screen capture, small, blurry, dark, logo, repeats, a better first photo) | `python3 scripts/photos/check_photos.py <file or link>… --out DIR` or `--list photos.tsv` (`--fix` writes cut, lightened copies; uploads nothing) | per business: each photo's size and problems, and one sheet to look at (MEH-4816) |

## The rules

- **Look here first.** Before a recurring step, find its row. A row exists →
  run the script. Do not re-derive its commands from memory.
- **Open the PR with a body that already passes.** Write the body to a file, run
  `scripts/pr/check-body.sh` (or `scripts/prepush.sh --body`) until it passes, then open
  the PR as a draft with that body (rule 46). Each body edit on a ready PR re-runs CI.
- **Read CI once per round, with the script.** At the time CI is expected to
  finish, run `scripts/ci/pr-ci-summary.sh` once. Do not read raw job logs
  unless the script printed no error lines for a failed check. Threads do not
  subscribe to PR activity (bot comments cost tokens); they schedule one check.
- **The third time, write the script.** A step done by hand for the third time (in this thread
  or one it knows of) becomes a script in this PR or the next. One-off work stays in the scratchpad (rule 42).
- **A script is safe to run twice.** It checks the state before it acts and
  says «already done» instead of failing or acting again. It prints a short
  summary, not raw output, and its header says what it does and why.
- **A new script gets a row here in the same PR.** No guard checks that the table is complete; the rule-5a reviewer asks.
