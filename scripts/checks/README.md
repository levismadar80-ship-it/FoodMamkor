# `scripts/checks/` — repo guards

**To add a guard: drop an executable `*.sh` here that exits non-zero on violation
and prints `file:line`. No workflow edit required.**

That sentence is the whole point of this directory. Before it existed, every
new guard needed its own workflow edit (MEH-671). Now a single generic job runs [`run-all.sh`](./run-all.sh), which discovers and runs everything in
here — thin YAML, fat script.

Checks that depend on a **date or a folder's age** do not belong here (they
would warn on PRs that did not cause them). They live in
[`scripts/health/`](../health/README.md) and run in the weekly repo health scan
(MEH-3615).

---

## The contract

A guard is any file in this directory that satisfies all four:

| Requirement | Why |
|---|---|
| **Executable** (`chmod +x`) and named `*.sh` | How the dispatcher identifies a guard. A non-executable `.sh` is reported as a `NOTICE` and **not run** — never silently skipped. |
| **Directly in `scripts/checks/`** (no subdirectories) | Discovery is `find -maxdepth 1`. Helper libraries can live in a subdirectory; they just won't be run as guards. |
| **Exit 0 = pass, non-zero = fail** | The only signal the dispatcher reads. |
| **Prints violations as `file:line`** | So the CI log is actionable without re-running anything locally. |

Everything else is up to the guard. It gets its own process, so it sets its own
strict mode and cannot affect its siblings.

### Also expected, by convention

- **Run from the repo root regardless of cwd.** Derive it rather than assuming:
  ```bash
  REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  cd "$REPO_ROOT" || exit 1   # the `|| exit 1` is load-bearing — see below
  ```
  Without `|| exit 1`, a failed `cd` leaves the guard grepping the wrong
  directory, matching nothing, and exiting **0** — a silently-passing check that
  reports `PASS`. `shellcheck` flags this as SC2164.
- **Stay fast.** The whole dispatcher run should stay ~1s. These are grep-level
  shape checks; no `npm install`, no full-history checkout, no network.
- **Start with a `Purpose:` header line** (within the first 40 lines). Its first
  sentence is the guard's row in the full list; `ci-catalog-guard.sh` fails
  without it.
- **Carry a file header** per the exec §14 contract
  (`.claude/rules/code-execution.md`) — `Purpose` / `Does NOT` / `History` earn
  their keep most on a guard, where the *scope* of a rule is the thing future
  readers get wrong.
- **Be grep-level on purpose.** A grep a reader can verify by eye beats a parser
  nobody maintains. Simple patterns false-positive, which is what the escape
  hatch below is for.

---

## Escape hatch — `guard-ok: <reason>`

Every guard should honour the same suppression marker, so contributors learn it
once:

```js
// guard-ok: this page's back link predates BackLink and ships its own icon
```

- Put `guard-ok: <reason>` in a comment **on the offending line, or on either
  adjacent line (±1)**.
- **A reason is required.** The bare marker is not enough — the point is that
  the next reader learns *why* the exception exists.
- The ±1 window and the naming both mirror the `rtl-ok` convention in
  `.claude/hooks/check-rtl.sh`, which is where this repo's suppression idiom
  comes from.

Reference implementation: `suppressed()` in
[`ui-pattern-guard.sh`](./ui-pattern-guard.sh).

---

## Running them

```bash
bash scripts/checks/run-all.sh        # every guard; works from any cwd
bash scripts/checks/ui-pattern-guard.sh   # just one, while iterating on it
```

`run-all.sh` runs **every** guard even after one fails — one run tells you about
all of them — then exits 1 if any failed. Each guard lands in one of three
outcomes, summarised as `PASS` / `WARN` / `FAIL`: a guard that passes quietly
prints nothing, and a guard that **fails**, or that **exits 0 having printed the
word `WARNING` or `WARNED`**, has its own output echoed inline (MEH-1715).

**Only a non-zero exit fails the run** — a `WARN` never does. To make a
non-fatal finding visible, print `WARNING`/`WARNED` (also matched in the plural)
and still `exit 0`; the match is case-sensitive and whole-word, so `WARN-ONLY`
and lowercase `warning` in prose are deliberately ignored.

Zero guards found is a `NOTICE` and exit **0**, not a failure.

---

**History on a PR runner.** `run-all.sh` fetches the base, the PR head and
staging once. A guard that needs more deepens only when
`git merge-base "origin/$GITHUB_BASE_REF" HEAD` still fails. Never run a fetch
with `--deepen` and no such test: it names no branch and downloads every
branch's history.

## Current guards

**The full list is [`docs/CI_CATALOG.md`](../../docs/CI_CATALOG.md) «כל שומרי
הקוד»**, generated from each script's own `Purpose:` header. The table below is
longer notes on some of the guards, not a list of all of them. A new guard needs
the header and `python scripts/ci/ci_catalog.py` (`scripts/merge-staging.sh` runs it
too), not a row here.

| Guard | Guards against | Ticket |
|---|---|---|
| [`ui-pattern-guard.sh`](./ui-pattern-guard.sh) | Producer-dashboard pages hand-rolling `EmptyState` / `BackLink` / text arrows in `he.json` back keys | MEH-999 |
| [`og-site-image-guard.sh`](./og-site-image-guard.sh) | A literal `og-image.png` / `og-image-en.png` under `frontend/{app,lib,components}` (the site preview image comes from `lib/og-site-image.js`; the PNG is 1.26 MB and WhatsApp drops it), and an `openGraph: {` block in `frontend/app` with no `images` and no `...x.openGraph` spread — Next merges metadata shallowly, so such a page shares with no picture. A spread is trusted, not followed. `--self-test`: clean green, missing image red, PNG literal red. | MEH-3590 |
| [`bypass-scope-guard.sh`](./bypass-scope-guard.sh) | A **Playwright browser context that puts the Vercel bypass secret in `extraHTTPHeaders`**, in `frontend/` or `scripts/`. That header goes to every host the page loads. A `request.newContext` with a `baseURL` is excused, and so is `guard-ok: <reason>`. `e2e/_qa-archive/` and `qa-artifacts/` are not scanned. The fix is `scopeBypassToOrigin()` in `frontend/e2e/_bypass-scope.mjs`. `--self-test` runs 8 cases, one of them a browser context opened right after a request context. | MEH-3607 |
| [`text-wrap-guard.sh`](./text-wrap-guard.sh) | **`break-all`** anywhere in `frontend/{app,components,lib,hooks}` (tests excluded): it split an email or a web address after one letter on a phone. An email → `ui/EmailAddress`; a web address → `[overflow-wrap:anywhere]` or pieces with `<wbr>`. Also a file under `frontend/{app,components}` that names **`CONTACT_EMAIL`** and is not on the guard's `ALLOW` list (with a reason): a new way to reach us links to `/contact`. `guard-ok: <reason>` excuses a line. `--self-test` runs 10 cases, one anchored to the real `/mcp` line. | MEH-2109 |
| [`heavy-media-guard.sh`](./heavy-media-guard.sh) | An **image or video tracked outside** `frontend/public/`, `frontend/e2e/visual/` (VRT), `logo/` and `docs/research/screenshots/2026-05/`. Checks the tree, not the diff, so it needs no base branch. QA screenshots go to the folder linked from the PR body; the 4,507 old ones are in history (`docs/media-archive.md`). `--self-test` runs 14 cases, two anchored to a real `frontend/public` file. | MEH-3534 |
| [`changelog-branch-guard.sh`](./changelog-branch-guard.sh) | A **code** PR also carrying `docs/CHANGELOG.md` / `HANDOFF.md` (MEH-1372). Docs-only PRs still pass. `--self-test` proves six classification cases plus two end-to-end base-resolution cases (MEH-1634). | MEH-1602 |
| [`length-cap-sync-guard.sh`](./length-cap-sync-guard.sh) | Length caps the backend owns, against its schema caps: `OWNER_BIO_MAX` in `backend/app/limits.py` must **equal** the `owner_bio` sanitize cap; `BUSINESS_DESCRIPTION_MAX`/`BUSINESS_TAGLINE_MAX` must stay **≤** every `description`/`short_description` cap (they are deliberately tighter UX caps). The forms read all three from the generated `server-constants.json`, so a frontend file that writes one of them as a number fails, and so does an owner-story form that stops importing `OWNER_BIO_MAX`. `--self-test` proves both directions, the missing-extraction fail-loud and the copy pattern. | MEH-1393, MEH-3531 |
| [`docs-ordering-guard.sh`](./docs-ordering-guard.sh) | A PR declaring `Describes-PRs: #N` where `#N` is **not yet on the base branch** — documentation landing ahead of the code it documents (rule 31b). **Warn-only.** Reports three states, never two: `MERGED` / `NOT MERGED` / `UNVERIFIABLE`, the last for a clone too shallow to answer — `repo-guards` checks out at depth 1, so collapsing those two nulls would make every warning meaningless. `--self-test` reconstructs the 16/08 incident (which cannot be reproduced live — #2974 has since landed), and its last case runs the matcher against this repo's **real** staging log rather than a fixture. | MEH-2103 |
| [`big-sites-guard.sh`](./big-sites-guard.sh) | **WARN until 2026-11-22, then BLOCKING** (`BLOCK_FROM`; skips release and dependabot PRs). A PR that changes `frontend/app` or `frontend/components` (tests and `.md` notes excluded, #5069) whose body has neither a `## Big sites` section nor `Big sites: n/a — <reason>` (workflow rule 37b). **Warn-only** — a pure bug fix is exempt and only a human can tell. Prints `skipped` (never `OK`) when there is no PR body to read, e.g. a push to staging. `--self-test` runs 9 cases, one anchored to a real repo file. | MEH-3110 |
| [`real-data-guard.sh`](./real-data-guard.sh) | **WARN until 2026-12-17, then BLOCKING** (`BLOCK_FROM`; skips release and dependabot PRs). A PR that changes `frontend/app`, `frontend/components`, `frontend/lib`, `backend/app/services` or `backend/app/routers` (tests and `.md` excluded) whose body has neither a `## Real data` section (3 real businesses or texts from the live site, the output, and reality) nor `Real data: n/a — <reason>` (workflow rule 47). Does not judge whether the cases are real; the rule-5a reviewer does. `--self-test` runs 15 cases, one anchored to a real repo file, one past `BLOCK_FROM` that must fail. A bare `n/a` with no reason does not count. | MEH-4124 |
| [`test-honesty-guard.sh`](./test-honesty-guard.sh) | A **new** test that can pass without checking anything: a pytest test with no `assert` / `pytest.raises` / mock `assert_*` / asserting helper in the same file; a skip or xfail (decorator, class, `pytestmark`, or `pytest.skip()` in the body) whose reason names no `MEH-<N>`; a non-strict xfail; a vitest `.only` (incl. `.only.each`); a vitest `.skip` / `.todo` / `.skipIf` / `.runIf` with no card on that line or the one above. Scanner: `lib/test_honesty.py` (AST for Python, line regex for vitest). Pre-existing findings live in `test-honesty-baseline.txt`, which **only shrinks**: a PR that adds a line fails unless it also changes the scanner. Escape hatch: `# no-assert: <reason>`. Self-test: `tests/test_meh3295_test_honesty.py`, with cases anchored to real repo files and a whole-repo control. | MEH-3295 |
| [`test-location-guard.sh`](./test-location-guard.sh) | A test file **no runner collects**: under `frontend/`, a `*.test.*` / `*.spec.*` outside `frontend/__tests__/` (vitest's `include`, `.js/.jsx/.ts/.tsx` only) and `frontend/e2e/` (Playwright's `testDir`); under `backend/` (alembic excluded), any `test_*.py` — pytest runs the repo-root `tests/`. Two such files sat in `frontend/lib/` green for months while one failed and one could not load. Self-test first (`--self-test`, cases anchored to real files); an empty `git ls-files` is reported void. Escape hatch: the `ALLOW` list in the script, with a reason. | MEH-3714 |
| [`clone-ratchet.sh`](./clone-ratchet.sh) | A block of **8+ meaningful lines copied from one source file into another** (`backend/app`, `frontend/{app,components,lib}`; tests, generated code and alembic excluded; blank, comment, import and bare-bracket lines are not counted). Scanner: `lib/clone_ratchet.py`. The copies that existed when it landed are frozen in `clone-baseline.txt` (`<shared windows> <file-a>|<file-b>`); a new pair or a bigger number fails, a pair that shrank prints a note — lock it in with `--update-baseline`. Self-test runs first on every call (`--self-test`: a shared block is found, boilerplate is not). Same idea as SonarQube «duplicated lines on new code» / jscpd with a threshold, with no new dependency. | MEH-3464 |
| [`mutation-guard.sh`](./mutation-guard.sh) | **WARN until 2026-11-22, then BLOCKING** (`BLOCK_FROM`; skips release and dependabot PRs). A PR that changes a file in `[tool.mutmut] only_mutate` (`backend/pyproject.toml` — auth, limits, pricing, billing, capabilities) whose body has neither `## Mutation` (the table from `bash scripts/mutation/run.sh`) nor `Mutation: n/a — <reason>`. Since MEH-4448 a `## Mutation` section also needs the report's `TOTAL |` line and no VOID / INCOMPLETE verdict («not measured locally» passed it while every run was void). The run is not on PRs; `recurring-checks.yml` runs it monthly. Prints `skipped` when there is no PR body or base branch, and a WARNING when the diff itself fails. Method and results: [`docs/research/mutation-testing.md`](../../docs/research/mutation-testing.md). | MEH-3295 · MEH-4448 |
| [`adr-citation-guard.sh`](./adr-citation-guard.sh) | An `ADR-NNN (MEH-XXXX)` citation in an always-loaded rule file (`.claude/rules/*.md`, `CLAUDE.md`, `AGENTS.md`) pointing at an ADR that never mentions that issue — i.e. a link that **resolves** but to an unrelated decision. Bare `ADR-NNN` mentions with no adjacent MEH id are ignored on purpose. `--self-test` proves the discriminating pair: the historical `ADR-017 (MEH-1741)` fails while the corrected `ADR-032 (MEH-1741)` and the genuine `ADR-017 (MEH-686)` both pass. | MEH-1761 |
| [`always-loaded-rules-cap-guard.sh`](./always-loaded-rules-cap-guard.sh) | The lines every session loads: `CLAUDE.md` plus every `.claude/rules/**/*.md` without a `paths:` frontmatter, over a ratchet cap (1,330 on 20/12/2026, when 2,000 lines became 1,317). Lower the cap when you move more into scoped files; raising it is Sapir's call (rule 32). `--self-test` runs as a preflight. | Sapir 20/12/2026 |
| [`claude-md-line-cap-guard.sh`](./claude-md-line-cap-guard.sh) | `CLAUDE.md` exceeding its own documented **80-line cap** — the file sets the cap, names `wc -l` as the instrument, warns *"never from memory"*, and then relied on memory to enforce it (architectural smell #2). Uses `wc -l` **on purpose**, because that is the command CLAUDE.md tells you to run and a guard reporting a different number would be a second owner for one fact; the one-line blind spot that creates — a final line with no trailing newline — is detected and reported rather than left to surface at 81. Warns at ≥78. `AGENTS.md` is a **symlink** (MEH-490) so it is counted once, but a real file there is warned about rather than skipped: the mirror having become two files that can disagree is exactly the MEH-1801 misreading. `--self-test` pins the boundary in **both** directions (79/80/81 — an off-by-one in `over_cap` reds exactly one case), both directions of the mirror predicate, the wc-undercount, and fail-loud on an unreadable file; it runs as a **preflight on every invocation** (builder-model-guard precedent), so CI gates the guard's own correctness. | MEH-1929 |
| [`claude-tool-path-rule-guard.sh`](./claude-tool-path-rule-guard.sh) | A workflow that lets Claude Code write a file with a `Write(<path>)` rule, which Claude Code ignores: only `Edit(<path>)` lets the Write tool write there. The visual reviewer was refused its answer file on every PR until 22/12 (MEH-3816). | MEH-3816 |
| [`visual-review-selftest.sh`](./visual-review-selftest.sh) | The verdict rules of the required `Visual review` status (`scripts/ci/visual-review.py`): what fails, what an answer settles, and that only an explained problem older than the PR does not block. Also runs the tests of the capture (`scripts/ci/__tests__/pr-screenshots.test.mjs`). | MEH-3816 |
| [`rules-inventory-guard.sh`](./rules-inventory-guard.sh) | A heading or numbered rule present in a frozen archive under `docs/rules-history/` but **missing** from its live `.claude/rules/` file — the condensing of the always-loaded rules silently dropping a rule. Inventory = every non-indented heading, every `29b`-style sub-rule heading, and every `N. **Title` keyed by its H2 + number + first four title words. Bodies are not compared (they were shortened on purpose); additions are not policed (rule 32). Intentional retirement goes through `docs/rules-history/RETIRED.txt`. `--self-test` is anchored on the real archive: an untouched copy passes, a dropped rule and a dropped heading each report exactly one miss, and an empty parse yields zero items (which the real run treats as a failure); it runs as a preflight on every invocation. | MEH-2338 |
| [`handoff-retention-guard.sh`](./handoff-retention-guard.sh) | **WARN-ONLY.** `HANDOFF.md` holding a `## YYYY-MM-DD` section older than 14 days, or passing 1,500 lines. The file is defined as "rolling 7-day" (CONTEXT §3) and reached 13,716 lines with nothing noticing. Undated sections are never guessed at. Prints the fix command (`python3 scripts/docs/knowledge_freshness.py archive-handoff`, in a docs-only PR). A file with zero dated headers is warned about, not passed, because "nothing stale" would be the reassuring answer to a broken parser too. | MEH-2346 |
| [`link-check-budget-guard.sh`](./link-check-budget-guard.sh) | The post-deploy link crawl drifting back to a full crawl on staging — the main suspect for the 09/11 Vercel suspension (MEH-2864). Runs `node scripts/link-check.mjs --self-test` and requires three case families to have run and passed: the budget resolver (8), the hosts in the real `post-deploy-checks.yml` (3), and an **end-to-end** crawl of a local 91-page fixture server through the real CLI (5) — staging must fetch exactly 40, one page per pathname, with unparseable hrefs not counted; the full-run control must fetch all 91. The e2e family exists because a resolver-only version stayed green with `MAX_PAGES = FULL_PAGES` (fresh review). Since «ייעול הבדיקות» also the per-run Vercel count (4: localhost 0, staging/preview/unparseable counted) the `--smoke` cap (3: ≤10 URLs, all five page kinds, no business page when none is listed), and `--smoke` end to end through the real CLI against local fixture servers (7: a listed business fetched, `[]` → SKIP, an object or a slug-less row → FAIL, a cross-origin redirect never carries the bypass secret and its hop is counted, a target with no 404 → FAIL). No network. | MEH-2864 |
| [`post-deploy-trim-guard.sh`](./post-deploy-trim-guard.sh) | The post-deploy workflow skipping the live checks when it should not, or under-counting what it sent to Vercel (MEH-2864 «ייעול הבדיקות»). Runs `scripts/frontend-touched.sh --self-test` (9: docs-only and frontend-tests-only pushes → skip; a frontend push and a backend push → check; the same answer when run from a subfolder; a new branch, a before-sha missing from a shallow clone and a missing sha → check, i.e. **fails safe**) and `scripts/checks/vercel_count.py` (7: 6 hosts — production, staging, a preview counted; localhost, Cloudinary and a look-alike host not — plus a child process proving the «requests to Vercel: N» line really prints at exit). Requires every case to have run. No network. | MEH-2864 |
| [`skills-layout-guard.sh`](./skills-layout-guard.sh) | A skill that is not hash-locked, or not mounted at exactly `../../.agents/skills/<name>` — the state four skills sat in for months (MEH-1055). Runs Pass 2b of `.claude/scripts/audit-skills.sh` (`--pass2b-only`, the same function, no copy): `[UNLOCKED]` (any verdict but `blocked` / a live `approved_local_unlocked` with no lock entry), the 30-day `approved_local_unlocked` clock with a strict `YYYY-MM-DD` date (`[UNLOCKED-NO-DATE]` / `-FUTURE` / `-EXPIRED`), and `[NOT-CANONICAL]` (a real dir or a retargeted symlink). Self-test first on 11 fixture trees with a fixed clock; then the real repo must be clean. Here rather than only in `skills-audit.yml` because no required gate aggregates that workflow. | MEH-1055 |
| [`skill-links-guard.sh`](./skill-links-guard.sh) | The detector `scripts/check-skill-links.mjs` stops telling a broken checkout from a good one. On Windows without Developer Mode git writes each symlink as a text file and local Claude Code loads no project skill; CI (Linux) can never see that, so this proves the detector instead: a fixture cloned with `core.symlinks=false` must make it exit 1 (with a control that the clone really holds a text file), a normal clone and this repo exit 0. | 11/12/2026 |
| [`features-route-guard.sh`](./features-route-guard.sh) | **BLOCKING.** A `page.js` under `frontend/app/[locale]/` with no row in the route inventory of `docs/FEATURES.md`, or an inventory row for a route that no longer exists (MEH-3175 — June–September 2026 had ~3,700 commits and zero edits to that file). Route groups `(x)` are stripped; only rows inside the inventory section count. An empty parse on either side fails instead of passing. `--self-test` (6 cases: the real doc vs the real tree, the real doc with one row removed and with a ghost row added, a synthetic tree with a route group and an unlisted page, and a doc with no inventory) runs as a preflight on every invocation. | MEH-3175 |
| [`skills-line-guard.sh`](./skills-line-guard.sh) | **WARN-ONLY until 2026-11-22, then BLOCKING** (`BLOCK_FROM`; skips release and dependabot PRs). A PR body with no `Skills:` line, or with `Skills:` and nothing after it — workflow rule 43 (match the task to skills before starting). Reads the body from `GITHUB_EVENT_PATH` like `docs-ordering-guard.sh`, so no workflow edit. A non-PR run reports "not a pull-request context" instead of passing or warning. `--self-test` (10 cases, including the repo's real unfilled PR template, which must warn) runs as a preflight on every invocation; making the matcher accept an empty answer reds 2 of them. | MEH-3176 |
| [`pr-evidence-guard.sh`](./pr-evidence-guard.sh) | **WARN-ONLY until 2026-11-22, then BLOCKING** (`BLOCK_FROM` in the script). Danger-style evidence by what the diff touches: a UI change (`frontend/app`, `frontend/components`, tests and `.md` notes excluded) needs ≥ 2 files under `qa-artifacts/` (rule 23) and a `Self-check:` line or `## Self-check` heading (rule 38); Hebrew added to `he.json` needs a `Copy approved:` line (rule 22); a `frontend/` or `backend/app` change needs the `run-e2e` label (rule 40) unless every such path, deleted and renamed ones included, is a unit test (`frontend/__tests__/**`, `*.test.*` outside `frontend/e2e/`, MEH-3694) and a `Reviewer:` line or a reviewer heading (rule 5a); a RED change (`backend/alembic/versions/`, `auth.py`, `routers/upload.py`) needs that line to name Fable or say Fable was refused (testing.md); a `backend/app/routers/` or `auth.py` change needs a `Security review:` line (security.md). Checks that the evidence is there, not that it is true. Rule 40's quoted E2E result is not checked (it exists only after the run). The workflow does not re-run on a body edit, so a line added to the body clears the red on the next push or label change. Skips release PRs (staging → main) and `dependabot/*`; a he.json line that only moved is not new copy. A diff git cannot produce is reported, never read as "no change". `--self-test` (42 cases, one anchored on a real component path); run over real open PR branches it named the missing `Self-check:` on #4777 and the missing `Copy approved:` on #4781. Over the 223 PRs merged 15–18/11 the reviewer and security-review lines would have flagged 129 and 76. | MEH-3176 |
| [`linear-close-line-guard.sh`](./linear-close-line-guard.sh) | **BLOCKING from 2026-12-09** (`BLOCK_FROM`; Sapir 09/12: block now, not after a warning week; skips release and dependabot PRs). A PR body that names a card only with `Refs MEH-N` / `Part of MEH-N` (no `Closes`/`Fixes`/`Resolves`) and has no `Remaining:` line, or an empty one — workflow rule 36. Measured 09/12: 27 of the last 38 merged PR bodies would warn, and cards such as MEH-4277 / MEH-4088 stayed open with no note of what was left. Body read like `skills-line-guard.sh`. Checks the line exists, not that it is true. `--self-test` (13 cases, one anchored on the body shape of PR #6070; a `Remaining:` matcher that always matches reds 5) runs as a preflight on every invocation. | MEH-4088 follow-up |
| [`reuse-line-guard.sh`](./reuse-line-guard.sh) | **WARN-ONLY** (skips release and dependabot PRs). A PR that ADDS a file under `frontend/components`, `frontend/lib`, `frontend/hooks` or `backend/app/services` (tests, `lib/generated/` and `__init__.py` excluded) whose body has no `Reuse:` line, or `Reuse:` with nothing after it. Asks "did you check what already exists" (Sapir 21/11); does not judge the answer, and does not find a re-implementation in other words (the rule-5a reviewer asks that). Body read like `skills-line-guard.sh`, added files like `big-sites-guard.sh` (`--diff-filter=A`). `--self-test` (14 cases: two anchored on the real `frontend/lib/highlight-match.js`, one through the real git diff reader on a throw-away repo, where `--diff-filter=M` reds it; an empty-answer matcher reds 2) runs as a preflight on every invocation. | MEH-3612 |
| [`existing-solution-guard.sh`](./existing-solution-guard.sh) | **BLOCKING from PR #5577**, a warning on older PRs (skips release and dependabot PRs). A PR that changes product code (`frontend/**` js/jsx/ts/tsx/mjs/css or `backend/app/**.py`; tests, e2e specs, generated files and `frontend/messages` excluded) carries `Existing solution: <what was checked in the library docs, source, changelog and on the web, and what was used or declined>` or `Existing solution: n/a — <reason>` (workflow rule 45, Sapir 30/11). It cannot judge the search; the rule-5a reviewer reads the line against the diff. |
| [`business-types-guard.sh`](./business-types-guard.sh) | **BLOCKING from PR #6021**, a warning on older PRs (skips release and dependabot PRs). A PR that changes business-facing code (`frontend/{app,components,lib,hooks}/**`, `frontend/messages/{he,en}.json`, `backend/app/{routers,services,schemas,models}/**`; tests, generated files and admin screens excluded) carries `Business types: <what was walked through the ten types of docs/business-types.md, gaps and what was done>` or `Business types: n/a — <reason>` (workflow rule 43, skill `business-type-check`, MEH-4423). It cannot judge the walkthrough; the rule-5a reviewer reads the line against the diff. |
| [`fix-proof-guard.sh`](./fix-proof-guard.sh) | **Warns until 29/12/2026, blocks from 30/12.** A PR titled `fix` / `hotfix` that changes product code carries `Fix proof:` (what `scripts/pr/fix-proof.py` prints: its tests fail with the fix taken out) and `Prevents:` (what stops this kind of bug, or `mitigation only, <MEH-N or PR>`) (code-change.md rule 50). It reads the lines; it does not run the tests or judge the cause. | MEH-4448 |
| [`announced-guard.sh`](./announced-guard.sh) | **BLOCKING from PR #6557**, a warning on older PRs (skips release and dependabot PRs). A PR that ADDS a page (`frontend/app/**/page.*`), a component (`frontend/components/**`) or a router (`backend/app/routers/**`), or edits `frontend/lib/business-features.js` (admin, dev, tests and generated code excluded), carries `Announced: <where users hear about it>` or `Announced: n/a — <reason>` (workflow rule 48, MEH-4506). It cannot judge the place; the rule-5a reviewer reads the line against the diff. |
| [`text-map-guard.sh`](./text-map-guard.sh) | **BLOCKING** (`Privacy:` from PR #6064, the other lines from PR #6065; older PRs warned; skips release and dependabot PRs). `docs/text-map.tsv` maps code paths to the user-facing text that describes them: the privacy policy (`Privacy:`), the terms (`Terms:`), the cookie notice (`Cookies:`), the owner guides (`Guides:`) and the outreach facts sheet (`Outreach:`). A PR touching a mapped path (tests excluded) carries `<Line>: updated — <where>` or `<Line>: n/a — <reason>` for every text it hits (MEH-4435, MEH-4436). The self-test fails when a map glob stops matching a tracked file. A new text that describes the site is a new row in the map, not a new guard. It cannot judge the answer; the rule-5a reviewer reads it against the diff. |
| [`kept-page-motion-guard.sh`](./kept-page-motion-guard.sh) | **BLOCKING.** A framer-motion element in `frontend/app` or `frontend/components` with a starting pose (`initial={{…}}`, `initial="name"`) or `whileInView` (MEH-3987). Pages are kept alive on Back and framer replays such an entrance each time the page is shown. `initial={false}` passes; an element that lives in the layout takes `guard-ok: <reason>`. It cannot see a pose passed through a variable or a spread; `frontend/e2e/flows/58-back-keeps-the-list.spec.ts` measures the real page. |
| [`hebrew-copy-skills-guard.sh`](./hebrew-copy-skills-guard.sh) | **WARN-ONLY until 2026-11-22, then BLOCKING** (the date is `BLOCK_FROM` in the script, so the switch needs no one to remember it; warn-only while the v1.5.6 train of ~50 PRs lands). A PR whose diff adds Hebrew text to `frontend/messages/he.json` while its `Skills:` line does not name both `hebrew-content-writer` and `clarify` (workflow rule 43). Skills named in prose, `none fit`, one of the two, or a name inside another word fail; a list under the `Skills:` line is read. Diff is `git diff --unified=0` against the base, counting every added line, so moving or re-indenting existing Hebrew counts too. A diff git cannot produce is an error (blocks from the date), never "no change". Body read like `skills-line-guard.sh`; a non-PR run, a release PR (staging → main) and `dependabot/*` skip. Checks that the line exists, not that the skills ran. From `COLD_BLOCK_FROM` (2026-12-17) the same PR also needs a `Cold read:` line with a few words after it (a bare line or `n/a` fails): the non-author read of testing.md «Rule 5a» (MEH-4124). `--self-test` (27 cases: both sides of both dates, one anchored on a real he.json line, three through the real git diff reader on a throw-away repo). | MEH-3176 · MEH-4124 |
| [`dependabot-major-guard.sh`](./dependabot-major-guard.sh) | **BLOCKING.** A dependabot PR whose title bumps one package across a MAJOR version (the major number changed, or in 0.x the minor) while its diff touches only manifests and lockfiles, and that has no `major-reviewed` label. anthropic 0.107.1 → 2.10.0 (#5154) passed every mocked test and would have switched off every AI feature in production. Grouped PRs (minor/patch by `.github/dependabot.yml`) and non-dependabot PRs skip. Clear it by doing the migration on the branch, or by adding `major-reviewed` after checking nothing must change. Also reads "update X requirement from >=A to >=B" titles. A GitHub Actions major (e.g. v3 → v4) is caught too, and because workflow files count as manifests, migration in a workflow still needs the label. `--self-test` (15 cases, one anchored on #5154's real title, one through the real event-payload reader) runs as a preflight on every invocation; breaking the major-version rule reds 2 of them. | MEH-3726 |
| [`doc-freshness-guard.sh`](./doc-freshness-guard.sh) | **WARN-ONLY.** A watched doc (`docs/CONTEXT.md`, `docs/BRAND.md`, `docs/PROJECT_INSTRUCTIONS.md`) whose `**Last reviewed:**` date is more than 120 days old, or which has no such line. Also: an Accepted ADR dated after `docs/CONTEXT.md`'s «Last reviewed» (ADRs outrank CONTEXT, so it may now contradict them), and a NOTICE naming any Accepted ADR with no `Date:` line, which that check cannot see. Both guards share one implementation, `scripts/docs/knowledge_freshness.py`. Its `self-test` covers synthetic cases and the repo's real `HANDOFF.md` and `CONTEXT.md`, and runs as a preflight on every invocation. A failing self-test is the only way either guard exits non-zero. | MEH-2346 · MEH-3407 |
| [`api-docs-route-guard.sh`](./api-docs-route-guard.sh) | A path in `backend/openapi.json` (kept fresh by `openapi-codegen-drift-guard.sh`) that `docs/DATA.md` never names — workflow rule 12 was prose only, and 25 of 202 paths had drifted out by 14/11/2026. Path params are compared as `{}`, a leading `/api` is ignored. Today's gaps sit in `api-docs-baseline.txt`, which only shrinks: a baseline line that is now documented, or whose path is gone, fails too (run `--update-baseline` after documenting). `.ai/diagrams/api-routes.md` is deliberately not checked — it is a map, DATA.md is the inventory. Self-test (12 synthetic cases, incl. sentence punctuation, `:id` params and the root path, + the real spec) runs as a preflight. | MEH-3192 |
| [`duplicate-name-guard.sh`](./duplicate-name-guard.sh) | A module-level function name (frontend `app/` `components/` `lib/`, backend `app/`) defined in more files than `duplicate-name-baseline.txt` allows — a second copy of a helper. Framework names (`generateMetadata`, `default`, ...) and test files are skipped. The baseline (144 names on 24/11/2026) only shrinks. Bodies are not compared; `clone-ratchet` does that. Self-test, anchored to `frontend/lib/money.js`, runs as a preflight. | MEH-3715 |
| [`one-owner-per-job.sh`](./one-owner-per-job.sh) | A UI job (site search, geolocation, scroll lock, modal overlay, map markers and tiles, distance, combobox, popular cities, favorite toggle, OTP field, «הועתק» state, image upload) done by a file that is neither its owner nor a frozen copy in `one-owner-per-job.json`. Each job is keyed on the API or endpoint a copy cannot avoid, so a copy in other words is caught where `clone-ratchet` and `duplicate-name-guard` are not. `known` only shrinks; an owner that stops matching its signal fails. Self-test (wrapped calls, comments, dead signal, every real owner) runs first. The ESLint twin `one-owner/no-second-owner` reads the same list. | MEH-4467 |
| [`unwired-route-guard.sh`](./unwired-route-guard.sh) | A backend route with **no caller anywhere in `frontend/`** — a feature built on the server with no button on the site (MEH-3182 was marked Done with its owner screen never built). Reuses `run_static()` from `scripts/check_api_contract.py`, whose «Orphan backend» count used to be printed and read by no one. Known cases sit in `unwired-route-baseline.txt` with a closed reason: `scanner-miss <file>` (the file must exist and spell the path's segments), `webhook`, `health`, or `pending-ui` / `admin-no-ui` / `unused` with a `MEH-<N>` card. The list only shrinks: a listed route that got a caller or was deleted fails too. Comments are stripped before matching. Self-test (10 cases, two anchored to real files: a real caller and a comment-only mention) runs as a preflight. | MEH-3523 |
| [`gate-wiring-guard.sh`](./gate-wiring-guard.sh) | A required aggregator (`ci-gate`, `deploy-gate`, `e2e-gate`) out of step with the jobs it votes on: a `needs:` entry that is not a job (workflow fails outright), a `needs.X` read that is not in `needs:` (resolves empty → every PR red), a needed job with no `R_*` vote, or an `R_*` the script never checks. Replaces DEPLOYMENT.md's "update both in the same breath". Reads `.github/workflows/` only. Comments are stripped before parsing, so a comment naming `needs.X` or `$R_X` neither reds nor counts as a check. Self-test (12 cases + the real ci-gate) runs as a preflight. | MEH-3192 |
| [`e2e-gate-selftest.sh`](./e2e-gate-selftest.sh) | A required aggregator (`e2e-gate`, `deploy-gate`) losing the shape that makes it refuse a job which never ran — the MEH-1742 hole, where `skipped` and `success` arrived as the same token. Four checks, each at a place a regression actually lands: `strict_ok`'s **body** is exactly `in success)` (widening it restores the whole hole with every name intact); the E2E leg is reached via `check_ran`, not `check`; the condition routing it still reads `FRONTEND_TOUCHED`/`BACKEND_TOUCHED` **and** carries no folded `true`/`false` constant (naming the variables is not enough — `if false && …` leaves them in the text); and `deploy.yml` guards **both** legs, not one. Comments are stripped first, as in `gate-wiring-guard.sh`: `# check_ran "Playwright E2E` satisfies a naive grep while the live gate calls plain `check`. A check on the gate's **shape**, not a behavioural test — a deliberate refactor reds it until the expectations are updated, and the failure message says so. Lived in `scripts/` until #4743 landed the strict form; promoting it before that would have redded every PR. Shown failing on 5 real weakenings (plus 2 refactor false-reds) against copies via `WF_DIR`. | MEH-1742 |
| [`e2e-self-skip-guard.sh`](./e2e-self-skip-guard.sh) | The two things about the E2E self-skip ratchet (`e2e-self-skip-ratchet.mjs`, run in the frontend lint job) that the lint job cannot hold, because a PR that changes only the ratchet or its baseline starts no lint job. (1) Runs the ratchet's pure self-test (`--self-test --no-eslint`, 15 cases; it prints that the ESLint control did not run). (2) Compares the per-rule totals of `e2e-self-skip-baseline.tsv` with the commit where the branch left staging (the PR merge commit's first parent; a release PR to `main` is skipped): a total that rises fails, unless the branch also changes the ratchet or its lint config, which prints a WARNING with the numbers. Rows moving between files and totals falling pass. A row with a non-numeric count, a missing file, a missing `node`, a base commit that cannot be found, or git failing on the diff fail instead of passing. An empty baseline is legal. Own self-test (8 cases, one on the real baseline) runs as a preflight. Does not run ESLint. | MEH-3520 |
| [`e2e-playwright-lint-ratchet.mjs`](./e2e-playwright-lint-ratchet.mjs) | Every file under `frontend/e2e`, linted with eslint-plugin-playwright's own `flat/recommended` set (config `frontend/e2e/playwright-recommended.eslint.config.mjs`; the three self-skip rules, networkidle and core `no-empty-pattern` are left to their owners). Zero findings since 17/12, and no baseline: any finding fails — a new `waitForTimeout`, `waitForSelector`, `force: true`, a value read once and compared instead of a web-first assertion, or a test with no expect. Plus the house rule `e2e-sticky/visible-before-click` (`frontend/eslint-rules/e2e-sticky.mjs`, MEH-3880): a click on a sticky/fixed control from its testid list needs a hard `await expect(x).toBeInViewport()` (or `await expectSeen(x)`) before it in the same block, after the last scroll; `toBeVisible()` and `expect.soft()` do not count: the first passes for a visible control outside the viewport, the second continues into the click after a failure (PR #6576, PR #6794 review). A deliberate case carries `// eslint-disable-next-line <rule> -- <reason>`; a disable with no reason is counted. Control first: four snippets (a wait, a force option, a test with no expect, a sticky click after a scroll with no wait), linted from stdin under a path inside `e2e/`, must each be reported, and fewer than 150 linted files fails (a dead ESLint is not a pass). Runs in `npm run lint:ratchet` (frontend lint job). 17/12: 106 findings measured, all fixed or explained (capture scripts: `dwell()` in `frontend/e2e/marketing/_pacing.mjs` is the one place a fixed duration is the deliverable). `--self-test`: 34 cases plus the control. | MEH-4707 |
| [`ci-gate-selftest.sh`](./ci-gate-selftest.sh) | `ci-gate` in `pr-checks.yml` going back to reading a required job that was `skipped` as a pass (the MEH-1582 hole). Models the aggregator and checks the live file still has the strict shape. Written 07/2026 and left outside this directory, so nothing ran it until 20/11. | MEH-1582 · MEH-3520 |
| [`ci-gate-cancelled-selftest.sh`](./ci-gate-cancelled-selftest.sh) | `ci-gate` going back to reporting a `cancelled` required job as a test failure, or to passing it (MEH-1907). Same history: written 09/2026, unwired until 20/11. | MEH-1907 · MEH-3520 |
| [`raw-color-tokens.sh`](./raw-color-tokens.sh) | A **new** colour in `frontend/{app,components,lib,hooks}` that bypasses the design tokens: a Tailwind palette class (`bg-gray-100`, `text-red-500`, `bg-white`), an arbitrary hex class (`bg-[#…]`) or a hex literal (a JS string, a colour inside a CSS-in-JS string, a CSS value). Ratchet with the `z-index-tokens.sh` shape: the existing occurrences (863 at birth, 618 after the ADR-038 red/amber codemod, 353 after `bg-white` → `bg-surface`) are frozen as a `path:literal` multiset in `raw-color-baseline.txt`; a new one reds, a stale line reds, so the file only shrinks. Carve-outs: token greens (`green-50/100/300/500/700/900`), `text-white`, `bg-black/<n>` scrims. Exception = `--update-baseline` + reason in the PR body. Groundwork for a theme switch (dark mode): only token colours can change with the theme. The MEH-1629 ESLint selector stays as the in-editor hint. `--self-test` covers 7 cases incl. a real-corpus anchor. | MEH-2717 |
| [`dark-surface-ratchet.sh`](./dark-surface-ratchet.sh) | A **new** dark background on the light site: `bg-green-700/800/900`, `bg-primary-dark`, `bg-text`, `bg-black`, gray-family 600+, or a dark `bg-[#…]`, in `frontend/{app,components}`. Covers what `raw-color-tokens.sh` lets through on purpose: a token green can still be a dark panel (the green-900 account sheet and the primary-dark cookie banner, Sapir 04/12). Hover / focus / responsive variants and opacity under /60 (scrims) are not surfaces. Same multiset shape; the intentional ones (footer, closing bands, toasts, tooltips, lightbox, filled buttons) are in `dark-surface-baseline.txt`. Exception = `--update-baseline` + reason in the PR body. Dark token names are read from `tailwind.tokens.json` by luminance (so an alias like `state-selected` = `primary-dark` is caught); the gold accent, CTA green and error red are not surfaces. Overlaps `raw-color-tokens.sh` on `bg-black` / gray / hex: removing one of those edits both baselines. A stale line fails, like the siblings. `--self-test`: 14 fixtures + a real anchor (`Footer.jsx`). | MEH-4309 |
| [`brand-lexicon-guard.sh`](./brand-lexicon-guard.sh) | A phrasing that `docs/BRAND.md` §7 forbids, entering the UI layer: `frontend/messages/*.json`, `frontend/{app,components,lib,hooks}` and `backend/app` (user-facing Hebrew lives there too — email bodies and the `detail=` strings `backend/app/routers/CLAUDE.md` requires be Hebrew). §7 asked for this check from MEH-1652 and it did not exist. **BRAND.md stays the SoT** — a rule in the guard with no line there is a bug in the guard. Rules are TAB-separated (`id`, forbidden ERE, same-line exception ERE, flags) because every pattern contains `\|`; `i` folds case. Carve-outs: «רישיון יצרן» (MEH-1264 licence name), «מורשה נגישות» (a professional title, not the ADR-022 tier term). Comments are stripped ACROSS lines, and `#` and docstrings in `.py` — the §14 file-header contract puts this very prose in docstrings. A triple-quoted string that is a VALUE (an email or WhatsApp body, `X = """…`) is scanned (MEH-3655; until then every `"""` was skipped and the onboarding emails were never read). Rule `feminine-address` holds ADR-037 on «אלייך». Rule `email-term` holds «מייל» over «אימייל», and `forward-arrow` flags a Hebrew letter right before «→» (a forward arrow is «←» in RTL; a leading «→ חזרה» and English «Next →» pass) (MEH-3665). Rule `singular-address` holds the ADR-037 amendment of 24/11/2026: «שלך», «לך», «אותך» and the other singular second-person forms, at a word start (MEH-3808). Quantifiers never sit on a bare Hebrew letter: with no UTF-8 locale `?` binds to the second byte of a two-byte char, so `(ה)?` and not `ה?`. Exception = `--update-baseline` + the reason written above the line. `--self-test` prints its own count (29 cases at MEH-3808), runs BEFORE the gate and voids the run if it fails; 4 of them are regressions from the rule-5a review of #4686, and 2 are anchored to real repo files. | MEH-3351 · MEH-3808 |
| [`no-emoji-backend-guard.sh`](./no-emoji-backend-guard.sh) | A new emoji in a `backend/app` string literal: email subjects and bodies, notifications, chat and moderation prompts (Sapir 22/11: no emoji on the site). The frontend has its own lock (`NoEmojiInComponents` / `NoEmojiInMessages`). Comments, docstrings and `re.*` patterns are skipped (the emoji validators in `alerts.py` and `schemas/catalog.py` spell the ranges to reject them). ✓ ✗ ✕ ★ ☆ are typography (MEH-1681). The existing ones sit in `no-emoji-backend-baseline.txt` per file and character; a new one is red, a drop prints a note to lower the baseline. `--self-test` (6 cases + 1 real file) runs first. | MEH-3668 |
| [`copy-length-guard.sh`](./copy-length-guard.sh) | A `frontend/messages/he.json` string longer than its kind allows: a button (leaf `cta`/`button`/`btn`/`submit`, a `cta_*` prefix or a `*_cta` suffix; `heading`, `pitch`, `title`, `hint`, `error`, `aria`, `toast` and the like excluded) over 3 words; an SEO title over 60 characters; a meta description over 160. SEO means `meta_title`/`og_title`/`twitter_title`/`page_title` anywhere, or `title`/`description` under `seo.*` or a `meta`/`*_meta` block. Logic in `copy_length.py`; the kind is read from the key path only, so a button key that says nothing (`save`) is not checked. Ratchet: what is over the cap today is in `copy-length-baseline.txt` (key, size, kind). A NEW key over its cap fails, a baselined key that GREW or changed kind fails, and a stale line (key gone, or now fits) fails, so the list only shrinks. A missing or malformed baseline fails by name. `--update-baseline` rewrites it. `--self-test` runs before the gate and prints its own count; one case is anchored to the real `map.filter.day_bridge_cta`, one to `seo.events.title`. Errors name `frontend/messages/he.json:<line>` of the exact key. Out of scope by decision: Hebrew spellcheck (no dictionary on the runner; Hspell is AGPL) and a 375 px longest-string render (`43-site-sanity.spec.ts` already checks overflow at 375/320). | MEH-3670 |
| [`messages-hygiene-guard.sh`](./messages-hygiene-guard.sh) | A **new** dead key in `frontend/messages/he.json` (no call site in `frontend/{app,components,lib,hooks}` reads it: no suffix as a string literal, no leaf under a namespace literal, no template literal such as `body.${b.key}.i${i}` or `${row}_brand`, or a `+ "_suffix"`, that can produce it), or a **new** copy of a Hebrew value (≥ 4 chars) that another key already holds, or a key written **twice in one object** of any `frontend/messages/*.json` (JSON keeps the last, so the other is dead text; two conflict resolutions left seven such lines, 22/12/2026; no baseline). Ratchet: `messages-hygiene-baseline.txt` (84 dead keys and 485 duplicated values as of 21/11/2026) only shrinks; a stale line is red. Leans to "used" so it does not red a live key — the price: a new dead key whose leaf is a common word (`title`, `cta`) under an existing namespace is not caught, and comments count as source. Logic and a 17-case self-test (with a parsed-0 control) in `messages_hygiene.py`. | MEH-3657 |
| [`backend-error-copy-guard.sh`](./backend-error-copy-guard.sh) | API error copy lives in `frontend/messages/*.json` `error.api.<code>`, not in a backend sentence (logic in `lib/backend_error_copy.py`). **E1** a raw Hebrew `HTTPException` detail in `backend/app` (literal, f-string, or a module constant of either) does not quote a UI label, carry an English word that is not a brand or format, or interpolate a collection / exception; `guard-ok: <reason>` ±1. **E2** every `api_error_detail(code, message)` has `error.api.<code>` in he.json equal to `message` word for word and a key in en.json, and every `error.api` key is emitted. **E3** per-file count of raw Hebrew details may not rise above [`backend-error-copy-baseline.txt`](./backend-error-copy-baseline.txt) (lower a line when it falls). `--self-test` runs first, anchored on `owner_products.py` and `routers/auth.py`. | MEH-1943 |
| [`prose-rules-guard.sh`](./prose-rules-guard.sh) | Rules that were only prose, now checked (logic in `lib/prose_rules.py`): **R1** every literal `detail=` of an `HTTPException` in `backend/app/routers/**` contains Hebrew (`routers/CLAUDE.md`); exceptions in [`hebrew-detail-allowlist.tsv`](./hebrew-detail-allowlist.tsv) with a reason, and a row that matches nothing fails, so the list only shrinks. A `detail=` built from a variable is not checked. **R2** `get_current_user_lenient` only in the three beacon handlers of `routers/producers.py` (MEH-1627). **R3** `.create_all(` only in `backend/app/startup.py`, no `_migrate_columns` (db.md, MEH-267). **R4** no `smtplib` / `geoalchemy2` import in `backend/app`, no postgis `CREATE EXTENSION` in a string in `backend/`, no postgis/geoalchemy in `backend/pyproject.toml` / `uv.lock` (backend.md). **R5** every `networkidle` in code under `frontend/e2e/{flows,visual}` has a `timeout` in its statement (testing.md, MEH-215). `guard-ok: <reason>` ±1 line for R2–R5. `--self-test` runs first and voids the run if it fails; it is anchored on `producers.py` (must find the 3 beacons), `startup.py`, `whatsapp_webhook.py` and `parity.spec.ts`. | MEH-3601 |
| [`fee-promise-guard.sh`](./fee-promise-guard.sh) | An absolute «בלי עמלות / no commissions» promise in `.agents/**` or `docs/outreach/**`, the texts agents and outreach draft from. The phrases are the `fee-` rows of [`outreach-banned-phrases.txt`](./outreach-banned-phrases.txt), which the outbound send gate (`.claude/hooks/agent_guardrails.py lint`) reads too; a missing, empty or uncompilable list fails. ADR-042 allows commissions on paid events, workshops, group buys and rescue bags; the site copy is owned by `PricingCopyGuard.test.js`. `guard-ok: <reason>` on the line for a history quote. `--self-test` covers 6 cases. Shown red on the pre-fix `.agents/product-marketing-context.md` (5 lines). | MEH-3389 |
| [`retired-wording-guard.sh`](./retired-wording-guard.sh) | A sentence the owner replaced that is still in, or returns to, any living file: site, emails, prompts, writing skills, docs. The sentences, what to say instead and who decided are rows of [`retired-wording.tsv`](./retired-wording.tsv); a decision that changes a sentence adds a row ([decisions/README.md](../../docs/decisions/README.md) «When a decision changes»). History folders are skipped; `retired-ok: <reason>` on the line for a quote. `--self-test` runs each row's own example and the marker. Shown red on its first run: 10 lines that the 22/12 rewrite had missed. | MEH-4780 |
| [`outreach-wording-guard.sh`](./outreach-wording-guard.sh) | In the message lines (`>` quotes, `|` table rows) of `.agents/skills/mehamakor-*` and `hebrew-human-comments`: the non-`fee-` rows of [`outreach-banned-phrases.txt`](./outreach-banned-phrases.txt), shared with the outbound send gate: «בתקופת ההשקה», «לא צריך לעשות כלום», «לא מחייב», «פרסומת», «אם לא מתאים», «מחקתי / אמחק», and «וכך יישאר» (dropped 07/12; until MEH-4438 the guard required it after «בחינם»). A missing, empty or uncompilable list fails. Businesses read these as a coming charge or a scam (02/12). `guard-ok: <reason>` for a row quoting a business. `--self-test` covers 10 lines (6 that must fail, 4 that must pass). Shown red on the pre-fix outreach skill (12 findings). | MEH-4136 |
| [`rtl-logical-props-guard.sh`](./rtl-logical-props-guard.sh) | A physical directional Tailwind class (`left-`, `right-`, `ml-`, `mr-`, `pl-`, `pr-`) in `frontend/{app,components,lib,hooks}`. **It owns no rule.** The pattern and both exception routes (`rtl-ok` in a ±1 window, PATH EXCEPTIONS) are copied from `.claude/hooks/check-rtl.sh`, and the allowlist is read from the hook's own file, so the two cannot disagree; widening the pattern is a change to the hook, which is Sapir's. What it adds is reach: the hook is `PreToolUse`, sees one edit at a time, only through Claude Code's Edit/Write, and fails open three ways — so a class from a commit made outside Claude Code, hooks off, a merge or a `git apply` landed with nothing red. Hard fail with an EMPTY baseline: measured 0 unexempted occurrences across 597 files, the `ms-`/`me-`/`ps-`/`pe-` migration being finished. Comments are stripped across lines, because the pattern matches the English words "left-to-right" and "right-aligned". `--self-test` covers 7 cases incl. a parsed-0 control that must itself go red, and runs before the gate. | MEH-3351 |
| [`whats-new-release-guard.sh`](./whats-new-release-guard.sh) | A **release PR** (base `main`) whose newest «מה חדש» entry in `frontend/lib/whats-new.js` is not newer than the newest entry in main's own copy (`git show HEAD^1:…`, the PR merge commit's main parent; the checkout is depth 2) — a version or hotfix shipped without its business-facing notes, or without an explicit `items: 0`. Only when main has no copy yet does it fall back to the latest `v*` tag via `git ls-remote` (tags are pushed by hand and can be skipped), and it **fails closed** when neither can be read. PRs into `staging` pass untouched. `--self-test` (preflight on every run, count derived): both comparison directions, a numeric-vs-text case (1.10.0 > 1.9.9), the first-entry parser on a file and on stdin, and the parser on the real data file. | MEH-3200 |
| [`whats-new-pending-guard.sh`](./whats-new-pending-guard.sh) | **Changesets for «מה חדש».** Into staging: a tool that goes live in `frontend/lib/business-features.js` (new, or `status` flipped to `"live"`) with no `- <id>: <draft>` line in `docs/release/whats-new-pending.md` and no `Whats-new: <id> none — <reason>` in the PR body. Into main: a release that leaves lines in that file. `--self-test` runs 11 synthetic cases (incl. an empty draft or a waiver reason pushed to the next line) plus the parser on the real registry. A base it cannot read fails closed (logic: `lib/whats_new_pending.py`). | MEH-3643 |
| [`tool-copy-sync-guard.sh`](./tool-copy-sync-guard.sh) | A file added to an existing tool's `codeRef` in `frontend/lib/business-features.js` while that tool's copy (`business_features.items.<id>` in `he.json`, read by /join and the assistant) stays the same, unless the PR body has `Tool copy: <id> unchanged — <reason>`. Shown red on the real MEH-3611 commit (the logo joined `gallery_story`). `--self-test`: 8 synthetic cases incl. a `[locale]` path and a waiver whose reason sits on the next line, plus the real registry (every `id:` parsed) and he.json. A base it cannot read fails closed (logic: `lib/tool_copy_sync.py`). | MEH-3643 |
| [`patch-register-guard.sh`](./patch-register-guard.sh) | A `docs/ci/*.patch.md` that the register (`docs/ci/patch-register.tsv`) does not track, or that the register gets wrong: a row marked `applied` whose marker string is missing from its target file, or whose doc still says NOT APPLIED; a row still `pending`/`decision` whose marker is already in the target (applied and never recorded). Pending and decision rows print a WARN with their age on every run, and a `pending` row (ready to paste) older than 14 days fails, so a staged patch cannot sit forgotten; a `decision` row never fails on age. There is no `unverified` state: all 70 docs were checked against the code on 20/11. `--self-test` runs 13 cases on a throwaway tree, one per rule. | MEH-3520 |
| [`whatsapp-link-owner-guard.sh`](./whatsapp-link-owner-guard.sh) | A string literal that starts a WhatsApp URL (`https://wa.me…`, `"wa.me/…"`, `api.whatsapp.com/send`, `web.whatsapp.com/send`, `whatsapp://send`, any case) in `frontend/{app,components,lib,hooks}` outside `frontend/lib/utils.js` (frontend.md «Shared helpers»: a second builder is the bug). Comment lines, tests and `lib/generated/` are skipped; prose like «a `wa.me` deep link» (no scheme, no slash) is not a builder. Does not see a literal that starts mid-string (`"Open https://wa.me/1"`). `guard-ok: <reason>` ±1. `--self-test` runs first (9 synthetic lines + an anchor: `utils.js` must hold ≥ 2 builders). Run over staging before MEH-3603 it named exactly the four hand-built sites. | MEH-3603 |
| [`e2e-seeded-id-guard.sh`](./e2e-seeded-id-guard.sh) | A statement in `frontend/e2e/` that navigates or requests (`goto…(`, incl. a goto helper's default argument; `request.get/post/put/patch/delete/fetch(`; `fetch(`) with a **numeric id of a seeded entity**: `?category=1`, `producer_id=7`, `/producers/77`, `/events/12`… The CI database is fresh and staging's is not, so the same row has another id (#5964 went red on staging only; #5980 reads ids by slug). Wrapped calls are followed up to 8 lines; comments and assertions on recorded writes are not scanned; an id held in a constant is not seen. `guard-ok: <reason>` ±1 for a call only a `page.route` stub answers. `--self-test` runs 21 lines plus the real `producers.spec.ts`. Red on the pre-#5980 spec (9 lines), green after this PR. | MEH-4408 |
| [`e2e-unroute-all-guard.sh`](./e2e-unroute-all-guard.sh) | A code line in `frontend/e2e/**/*.ts` that calls `unrouteAll(` (page or context). It also removes the `_cloudinary-stub` fixture's routes (unstubbed-`/me` guard, email-status answer, Cloudinary), and the 401 that follows ends a fake session at random (#6232). Register the new stub instead: the newest route wins. Comment lines are skipped; a call split before the `(`, an alias, or a non-`.ts` file is not seen. `guard-ok: <reason>` ±1. `--self-test` covers 11 lines plus the real `dashboard-edit-cards.spec.ts` (comments only). Red on the pre-fix tree (3 lines: dashboard-shell ×2, map-02), green after. | MEH-3880 |
| [`e2e-fake-token-fixture-guard.sh`](./e2e-fake-token-fixture-guard.sh) | Flags recognizable direct token writes or stubbed login replies in `.ts` E2E files lacking the shared fixture import or a documented guard exception. Indirect keys, multiline writes and storageState are not detected. Self-test covers six synthetic files plus the real spec30, and missing scan roots fail. | MEH-4707 |
| [`access-register-guard.sh`](./access-register-guard.sh) | A workflow `secrets.X` / `secrets['X']`, a Worker folder under `infra/cloudflare/`, an `infra/apps-script/*.gs` or a known vendor config file (`.mergify.yml`, `.github/dependabot.yml`, `frontend/vercel.json`, …) with no entry, in backticks, in a **table row** of `docs/ACCESS.md` (a mention in prose does not count). Exits 2 when the secret scan sees nothing (dead probe). Shown red on 20/12 with 13 missing, then with one row removed and with a name only in prose. | MEH-4234 |
| [`access-staleness.sh`](./access-staleness.sh) | **Never fails.** Rows of `docs/ACCESS.md` §2 / §5 whose «Last checked» is `unchecked` or over 120 days old. Prints WARNING only when `GITHUB_EVENT_NAME` is `schedule` or `workflow_dispatch`, so the weekly job files it and PRs stay quiet. Exits 2 when it finds no rows between the markers. | MEH-4234 |

### File taxonomy — what `changelog-branch-guard.sh` calls "docs"

The guard's whole verdict turns on one question: **is this diff a code change?**
That means the docs/code split is the guard's real interface, and it is worth
stating outright rather than leaving readers to infer it from a `case` statement.

`is_docs_path()` returns **docs** for exactly these:

| Pattern | Examples | Why |
|---|---|---|
| `docs/**` | `docs/CHANGELOG.md`, `docs/DESIGN.md`, `docs/audits/…` | the documentation tree |
| `.claude/**` | `.claude/rules/workflow.md`, `.claude/hooks/…` | agent configuration + rules |
| `.ai/**` | `.ai/diagrams/api-routes.md`, `.ai/diagrams/db-schema.md` | session-start diagrams — rule 12 requires them in the same PR as the code they document (MEH-1607) |
| `HANDOFF.md` | — | an append-only log itself |
| **root-level** `*.md` | `CLAUDE.md`, `AGENTS.md`, `README.md` | documentation that happens to live at the repo root |

Everything else is **code**, including some things that look like docs:

| Pattern | Examples | Classified |
|---|---|---|
| nested Markdown | `frontend/components/CLAUDE.md`, `backend/**/*.md` | **code** — it ships beside the code it documents, and a PR touching it is a code PR |
| `.github/**` | workflows, PR/issue templates — *including* `.md` ones | **code** |
| root-level non-Markdown | `package.json`, `Dockerfile`, `.gitignore`, `LICENSE` | **code** |
| everything under `scripts/`, `tests/`, `frontend/`, `backend/`, `qa-artifacts/` | — | **code** |

The root-level `*.md` arm exists because the guard **got this wrong on its first
real customer**: PR #2228 corrected `CLAUDE.md` (the rule this guard enforces)
and the guard classified `CLAUDE.md` as code, which would have blocked that PR
from carrying its own CHANGELOG entry. `--self-test` case 4 now locks the fix —
remove the arm and the self-test goes red rather than the behaviour regressing
quietly.

#### Deliberately NOT decided

These have never come up, so the guard's current answer is an accident of the
patterns above rather than a considered decision. **Decide them the first time
one actually blocks a PR** — don't pre-emptively widen the taxonomy:

- **`.github/**/*.md`** (PR / issue templates) — currently **code**. Arguably
  documentation, but a PR touching it is unusual and rarely also a docs backfill.
- **A root-level doc with no `.md` extension** (`LICENSE`, `CODEOWNERS`) —
  currently **code**. No such PR has needed a CHANGELOG entry yet.
- **`qa-artifacts/**`** (screenshots) — currently **code**, which is deliberate
  for now: they are evidence attached to a code change and travel with it.
- **A docs-only PR that also touches `docs/ci/*.patch.md`** — currently **docs**
  (under `docs/`), even though those files are staged workflow YAML.

If one of these bites, the fix is one `case` arm plus a `--self-test` case. Do
both — a taxonomy change without a locking case is how the CLAUDE.md defect got
in.

### The one guard that needs a diff

`changelog-branch-guard.sh` is the first guard here that reasons about the
**PR's diff** rather than the working tree, which the `repo-guards` job does not
hand it: that job checks out shallow (depth 1) and passes no base SHA. The guard
therefore resolves its own base — `$CHANGELOG_GUARD_BASE`, else the **first
parent of `refs/pull/N/merge`**, else `$GITHUB_BASE_REF` (fetched at
`--depth=1` when absent), else the local default branch — and **exits non-zero
if it can resolve none**, rather than reporting OK for a check it never ran. If
you write another diff-based guard, reuse that ladder; a guard that silently
passes when it cannot see the diff is worse than no guard.

**MEH-1634 — a resolvable base is not automatically a *correct* one.** The
first three rungs above used to be two, and the guard diffed the merge ref
against whatever the base branch's tip happened to be at run time. Those are
different commits: GitHub rebuilds `refs/pull/N/merge` on push, not
continuously, so anything that lands on `staging` in between shows up in a
two-dot diff **in reverse**, as though the branch had deleted it. Run
`30248101409` (27/07) red-lined a docs-only PR over "47 code files" while the
same run's paths-filter reported neither stack touched. So each base now carries
a `frozen` / `moving` tag: two-dot is only used against a frozen base (where it
is exact), a moving base requires a real merge base and three-dot, and a guard
that can do neither **fails loudly instead of answering**. Any diff-based guard
you add inherits this problem — resolve the PR's own merge base, not a tip.

## Not run from here

`scripts/check_env_drift.sh` keeps its **own** CI job (`env-drift`,
`pr-checks.yml:468`) and its own named leg in the `CI gate (required)`
aggregator. It is not a zero-config grep guard — it diffs env vars read by code
against every `.env.example` across both stacks — and folding it in would
collapse a named required check into a generic one. Its workflow edit is already
spent; this directory is for guards that would otherwise need a new one.

---

## `eslint-ratchet.mjs` — ESLint findings that only go down (MEH-3160)

Not a `.sh`, so the dispatcher does not run it: it needs `node_modules` and runs
in the Frontend Knip job through `npm run lint:ratchet`. It gates only the rule
ids or `prefix/`es in its `GATED` list (the repo's `no-restricted-syntax`
selectors, React hooks, Next, dead code, unsafe regex; since MEH-3829 also
`design-system/` and `jsx-a11y/`). Each rule's total in
`eslint-ratchet-baseline.tsv` may not rise. `--update-baseline` rewrites the
rows and refuses a higher total unless `--allow-increase` is given, for a new
rule born at today's count. Every run first requires ESLint to report one known
baseline finding (the control), so a dead ESLint cannot pass as zero.

One rule is counted in points: `sonarjs/cognitive-complexity` (MEH-4467). Its rows
hold how far each file's functions are over the limit of 15, summed, so making a
tangled function worse raises the number and splitting it lowers it. Until
30/12/2026 a rise only warns. Only points the change itself adds count: when the
total is over the baseline, the files the change touches are linted again as they
were before it. To fix a red: move the branch you added into a
small function, hook or component.

## Not every file here is a guard — `console-sweep.mjs` (MEH-1966)

`console-sweep.mjs` is a **diagnostic tool**, not a guard, and the dispatcher
will never run it: `run-all.sh` discovers executable `*.sh` at depth 1, and this
is `.mjs`. That is deliberate rather than an oversight — it drives a real
browser against a running app and takes minutes, which violates the *stay fast,
no network* convention above. Run it by hand:

```bash
cd frontend                                    # where playwright is installed
node ../scripts/checks/console-sweep.mjs --self-test        # classifier only
node ../scripts/checks/console-sweep.mjs --base http://localhost:3000
SWEEP_PASSWORD=… node ../scripts/checks/console-sweep.mjs --dashboard --base http://localhost:3400

# From a CC sandbox against a live https:// target, cap TLS at 1.2 — the
# sandbox's Chromium offers a TLS-1.3 ClientHello the Vercel edge drops,
# which surfaces as ERR_CONNECTION_CLOSED and looks like the site is down.
# Opt-in, because real browsers and CI runners must NOT be downgraded.
SWEEP_TLS_MAX_12=1 node ../scripts/checks/console-sweep.mjs --base https://staging.mehamakor.co.il
```

Other env vars: `SWEEP_CHROMIUM_PATH` (point at an existing Chromium instead of
downloading one), `SWEEP_EMAIL` / `SWEEP_PASSWORD` (the seeded owner for
`--dashboard`), `SWEEP_OUT` (JSON output path, same as `--out`).

It **refuses to report 404s** (exit 2) when a majority of routes 404 or when
`NODE_ENV` is set in its own process, because that shape is environmental far
more often than real — MEH-1966's first run called 18 of 18 routes broken, and
the cause was an exported `NODE_ENV` on the dev server. `--control` lifts the
refusal once you have re-run against a default-env server.

If you later want a *guard* out of this (e.g. "no new console errors on `/`"),
that is a separate `*.sh` that shells out to this tool — keep the tool
non-blocking.

---

## CI wiring

One job, `repo-guards`, runs `bash scripts/checks/run-all.sh` and is wired into
the `CI gate (required)` aggregator. Because it is generic, **adding a guard
never touches it.** The exact YAML for Sapir to apply is
[`docs/ci/repo-guards.patch.md`](../../docs/ci/repo-guards.patch.md).
