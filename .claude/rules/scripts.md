---
paths:
  - "scripts/**"
---

# Scripts for recurring steps — run the script, not the steps

A step a thread does again and again has a script here; run it instead of the
hand steps.

## The index

| Step | Script | What it prints |
|---|---|---|
| Read a PR's CI | `bash scripts/ci/pr-ci-summary.sh <pr>` | counts, up to 25 log error lines per failed check, NOTEs on older failed runs; exit 0 green, 1 failed, 2 running or cancelled, 3 checks unreadable |
| Which open PR can move now | `python3 scripts/pr/next-prs.py` | each PR's next step |
| Before closing a PR without merging it; list a merge train's `## Members` | `python scripts/pr/landed-check.py <pr> …`; `python scripts/pr/close-train-members.py --list <pr>@<sha> …` | MATCH, CARRIED #N or REVIEW NEEDED, no leave to close |
| Prove a bug fix, find its twins (rule 50); bug types that came back although a check holds them | `python scripts/pr/fix-proof.py [--commit <sha>]`; `python scripts/pr/variant-hunt.py '<regex>' [--without '<regex>'] [--commit <sha>]`; `python3 scripts/pr/bug-history.py --returned` | `Fix proof:` line: PROVEN, NOT PROVEN or UNMEASURED; `Siblings:` line: places left, once the search sees the fixed bug; a table (monthly in CI) |
| Check the PR body before opening the PR or editing its body | `bash scripts/pr/check-body.sh <body-file> [--title t] [--labels a,b]` | PASS / FAIL and message per body guard |
| Everything CI would fail on, before a push | `bash scripts/prepush.sh [--body <file>]` | PASS / FAIL, in parallel: guards, related tests, API contract, `// @ts-check` types, lint, body guards (`--body`); a failure's last lines; sets a push hook |
| Release staging to main (Sapir merges) | `python scripts/release/release.py prepare`, `… ready`, after her merge `… finish`; `python scripts/release/reliability.py` before (`budget`, `vitals`) it; after it `scripts/release/release_check.py` runs hourly from `release-check.yml` (`--dry-run`; by hand `reliability.py after`); on the PR, `home_pictures.mjs` runs itself | draft release PR: version, grouped notes, rollback target; `finish` tags, publishes the GitHub Release and opens the back-merge PR; a verdict line on the error budget, errors and speed vs the previous release ([docs/SLO.md](../../docs/SLO.md)) |
| See where code quality is heading (monthly in CI); which random request crashes the server, what a scanner sees on the live site, whether staging's reset ran (weekly in CI) | `python3 scripts/ops/quality_report.py [--days 30]`; `TEST_DATABASE_URL=… bash scripts/ops/api_fuzz.sh`; `python3 scripts/ops/passive_scan.py`; `python3 scripts/ops/staging_data_age.py` | sizes, complexity, tests and their share, copied and dead code, lint debt and coverage floors vs N days ago, churned big files, repeated tests, files that change together; each route that crashed twice; findings not in `passive_scan_accepted.tsv` (exit 2 = no verdict); staging data's age |
| Set up a new page's paperwork | `python scripts/scaffold/new-page.py <route> "<what>" --section "<FEATURES heading>" [--feature <slug>] [--area <area>]` | route rows in `docs/FEATURES.md` and the feature doc, a «not checked» row in `docs/checks/rows/`, the PR body lines needed |
| Example address for a page behind a link (local copy) | `cd backend && python scripts/example_links.py`; `example_admin_queue.py` | addresses |
| Run the tests a change can affect | `python scripts/test_related.py` | the vitest / pytest run for the changed files only (testing.md) |
| Open a PR (draft, then ready once; workflow rule 46) | `bash scripts/pr/open-pr.sh --title <t> --body-file <f> [--base staging] [--label <l>]… [--keep-draft] [--over-limit "<why>"] [--known-red "<guard: why>"]` | the PR number and URL; a re-run adds missing labels only; refuses at 30 open PRs, what CI refuses (1-5 min), or origin not at HEAD |
| Run a long pytest set in chunks that survive a container reset | `bash scripts/test-chunks.sh (--related \| --list <file>) [--size N] [--out <dir>]` | a line per chunk; exit 1 if a test failed, 3 if the DB is not answering or a chunk printed no summary |
| Sync the branch with staging before a push | `bash scripts/merge-staging.sh` | the merge, with message JSON and `openapi.json` conflicts settled (workflow rule 25) |
| Check the Skills: line names the skills `.claude/required-skills.json` needs for the changed files | `bash scripts/checks/required-skills-guard.sh` (`--self-test`) | OK, or a warning naming the missing skills; warn only, the CI Visual review runs their checks |
| Run every repo guard locally | `bash scripts/checks/run-all.sh` | verdicts, as CI's «Repo guards» |
| Who calls a function, its tests, a file's importers (cloud only) | `python3 scripts/code_map.py callers\|def\|tests\|importers <name>` | file:line per use, fewer tokens than `rg`; first run 1-2 minutes |
| Check the frontend calls real routes | `python scripts/check_api_contract.py` | mismatches and orphans (testing.md) |
| Change the same thing in more than 5 files (`script-first-guard.sh` warns when the PR body names no script) | a codemod in `scripts/codemods/`; for the word «חנות» (ADR-049): `python scripts/checks/owner_word.py list`, `prepare <word> <out.tsv>`, read it, `apply <in.tsv>` | the files changed and the ones it could not change (STANDING_RULES) |
| Move a hand-written part onto its owner | `scripts/codemods/<name> [--dry] <file>…`: `button.mjs`, `button-busy.mjs`, `button-pills.mjs`, `card.mjs`, `dashboard-page.mjs`, `external-link.mjs`, `html-field.mjs`, `price-nbsp.mjs`, `real-session.mjs`, `as_utc.py`, `meh1943_error_codes.py` | moved / left, why |
| Type the ORM columns (`Mapped[...]` + `mapped_column`), then drop what mypy calls unused | from `backend/`: `uv run --frozen python ../scripts/codemods/mapped_columns.py [--dry]`, then `python3 ../scripts/codemods/drop_unused_ignores.py <mypy output>` | columns converted and LEFT ones; ignores and casts removed |
| Draw the map background again (new look, or old roads and names) | `scripts/map-tiles/` (`render.mjs`, `seams.mjs`, `pack.mjs`; steps in its README) | progress per worker, pixels that differ where two drawings meet, the packs to upload and their size |
| See how much explaining text each screen shows before a tap; find lines over 75 characters on a computer; hear a page as a blind visitor does | `node scripts/qa/text-sweep.mjs --role owner [--base URL]`; `node scripts/qa/line-length.mjs` (same flags); `repeated-looks.mjs`; `bash scripts/qa/screen-reader/listen.sh <url> [headings] [tabs]` | screens ranked by explanation words, lines repeated across screens (COPY_STYLE.md §9); too-long lines (DESIGN.md «Line length»); a real screen reader's phrases, in order |
| Retake our screens for the guides, /join and /join/orders, or check outside links | from `frontend/`: `node e2e/marketing/site-pictures.mjs [--check] [--only edit-bio]`; `bash scripts/ops/open-pictures-pr.sh <report>` opens a PR; /join: `scripts/product-shots/stack.sh up`, then `run.mjs`; links: `python3 scripts/ops/outside_links.py`; laws: `law_watch.py` | pictures: same / changed / failed; links: OPEN / BROKEN / NOT CHECKED |
| See which skills merged PRs ran, and which repo skills none named | `python scripts/skills/usage_report.py [--days N]`; after changing a skill description `python3 scripts/skills/pick_check.py` | skill counts from `Skills:` lines, repo skills no PR named; hits per run on 28 tasks, base vs yours |
| See what was checked on the site and what was not, or record a check; check that a page sweep covered every route | `python scripts/ops/check_tracker.py report [--runs]`; `… mark "<item>" <check> passed\|found --evidence <link> --commit <sha>`; `… add <area> page\|part\|window\|state\|site "<item>" <check>`; the sweep: `node scripts/qa/sweep-coverage.mjs <list>` | counts, failed or expired, next 10 to check, a table per area ([docs/checks/README.md](../../docs/checks/README.md)); routes with no URL and no skip reason |
| Try a changed review brief, checklist or model on past PRs and screenshots with a known answer | `python3 scripts/evals/reviewer_eval.py prepare <new dir> code` (or `visual`, a set, ids), then `answers` | one folder with a `brief.md` per case; steps and last result in [docs/evals/reviewer.md](../../docs/evals/reviewer.md) |
| Check a business's photos before they go on a page (bars of a screen capture, small, blurry, dark, logo, repeats, a better first photo) | `python3 scripts/photos/check_photos.py <file or link>… --out DIR` or `--list photos.tsv` (`--fix` writes cut, lightened copies; uploads nothing) | per business: each photo's size and problems, and one sheet to look at |
| Capture pages | before: `node scripts/qa/screens.mjs check [--routes /a,/b]`, then `node scripts/qa/discovery-sweep.mjs --stale`; own capture: `screens.mjs save <folder>`. After a sweep: `node scripts/qa/sweep-coverage.mjs <list>`; `gallery-site.mjs` | CURRENT with the file to open, or CAPTURE with the reason; after capture, only new or changed pictures; routes with no URL and no skip reason |

## The rules

- **Look here first.** Before a recurring step, find its row and run the
  script; do not re-derive its commands from memory.
- **Open the PR with a body that already passes.** Write the body to a file, run
  `scripts/pr/check-body.sh` (or `scripts/prepush.sh --body`) until it passes, then open
  the PR as a draft with that body (rule 46).
- **Read CI once per round, with the script.** At the time CI is expected to
  finish, run `scripts/ci/pr-ci-summary.sh` once. Do not read raw job logs
  unless the script printed no error lines for a failed check. Threads do not
  subscribe to PR activity; they schedule one check.
- **The third time, write the script.** A step done by hand for the third time (in this thread
  or one it knows of) becomes a script in this PR or the next. One-off work stays in the scratchpad.
- **A script is safe to run twice.** It checks the state before it acts and
  says «already done» instead of failing or acting again. It prints a short summary.
- **A new script gets a row here in the same PR** (`ScriptsIndex.test.js`).
