## Summary

<!--
1-3 bullet points: what changed + why.
Example:
- Add `?q=` full-text search to `/producers` endpoint
- Show "תוצאות עבור: X" heading in ProducersClient when search is active
-->

-
-

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Docs / config only (skip mobile testing)
- [ ] Hotfix (direct to `main` — back-merge to `staging` immediately after)

## Bug fix

<!-- Title starts with fix or hotfix and product code changed? (.claude/rules/code-change.md rule 50)
"Fix proof: <what python scripts/pr/fix-proof.py prints>"; an e2e-only fix adds "by hand: <what went red with the fix reverted>".
"Prevents: <the test, guard or default that stops this kind of bug>" or "Prevents: mitigation only, <MEH-N or PR>".
"Siblings: <what python scripts/pr/variant-hunt.py '<the wrong code as a regex>' prints>";
no regex finds it (design, wording): "Siblings: looked at N of M screens (states after an action included), found X, fixed Y, left Z: <why or #PR>, not seen: <which, or none>" (or "strings");
or "Siblings: one of a kind, <why>".
"Pattern: <type of bug>": a key from the third column of docs/bug-history.tsv (state-gap, failed-read, promise…), or "new, <a few words>" (blocks since 31/12/2026).
"Missed by:" only when that type already has a check (python3 scripts/pr/bug-history.py --held <type>): why the check did not see this bug, and what was widened (blocks from 03/01/2027). -->

Fix proof:
Prevents:
Siblings:
Pattern:
Missed by:

## Guardrail change

<!-- Removes or weakens a deny entry, hook, guard, merge condition, gate job, lint rule, blocking date, a written rule, or deletes a test?
"Guardrail change: <what got smaller and why>"; for the rows the guard marks [needs Sapir], end with "— Sapir <date> cmsg_<message id>".
scripts/checks/guardrail-shrink-guard.sh blocks without it (rule 32). Otherwise delete this section.
Touches sign-in, upload or permission code? Add "CVE check: <libraries searched, what applies>" (security.md; blocks from 30/12).
Touches money code (`is_money_file` in scripts/checks/pr-evidence-guard.sh)? Add "Money review: <what the fresh reviewer found with adversarial-review-money.md>" (blocks since 31/12/2026).
"Missed by:" only when that type already has a check (python3 scripts/pr/bug-history.py --held <type>): why the check did not see this bug, and what was widened (blocks from 03/01/2027). -->

Guardrail change:

<!-- Changes a rule, a skill of ours, DESIGN / CONTEXT / BRAND / STANDING_RULES or a decision, or edits a text of
the site whose old words are still elsewhere (`python3 scripts/checks/replaced_wording.py origin/staging`)?
"Replaces: <row ids in scripts/checks/retired-wording.tsv>" or "Replaces: nothing — <why>"
(docs/decisions/README.md «When a decision changes»). A row id also needs "Outside: <what was
searched in Drive and project memory, and what changed>". Otherwise delete both lines. -->

Replaces:
Outside:

## Reuse

<!-- Adds a file under frontend/components, frontend/lib, frontend/hooks or backend/app/services?
Search with python3 scripts/code_index.py <words> and the catalog in frontend/components/CLAUDE.md first, then fill in:
"Reuse: <what you reused or extended>" or "Reuse: none fit — <what you searched>".
scripts/checks/reuse-line-guard.sh warns when this is empty (MEH-3612).
Adds a test file? "New tests: <why no existing file fits> — <the real failure it catches>"
(.claude/rules/testing-specs.md «Three questions before a new test file»). -->

Reuse:
New tests:

<!-- Adds a library to package.json or pyproject.toml, a work tool included? In plain words, for Sapir:
"New library: <name> — <what it does>, <why we need it and what else you looked at>, <its licence>".
One line each; pr-evidence-guard.sh blocks without it. Otherwise delete this line. -->

New library:

---

## Builder model

Every commit carries a `Builder-Model:` trailer naming the model the session ran
as. It is a record, not a gate: no check reads it since 16/12 (MEH-1668). The
independent review is the fresh reviewer subagent of rule 5a.

```
Builder-Model: claude-opus-5
```

Last block of the commit message, beside `Closes MEH-XXXX`. Amend with
`git commit --amend` if the guard flags it. **Warn-only until 2026-08-17; it
blocks after that** — the date is checked by the guard itself, not by anyone
remembering.

- [ ] Every commit in this PR carries a `Builder-Model:` trailer
- [ ] The declared model differs from the pin in `.github/workflows/claude-review.yml`

---

## Automated checks (CI enforced — must pass before merge)

- [ ] `npm run build` green
- [ ] `pytest tests/test_api.py` green

## Self-checks by the session (required before marking Ready for Review)

- [ ] The rule-5a fresh reviewer ran on the diff — every finding fixed or answered (its brief carries `/adversarial-review` + the variant that fits)
- [ ] `.claude/rules/` updated if this PR changed a dependency's behaviour or a build/test/deploy command (a stale rule line is injected into every session — see `.claude/rules/frontend.md` § Maintenance)
- [ ] Used an existing shared component for every button, field, dialog, heading and empty state this PR adds — checked against the «Shared components» table in `frontend/components/CLAUDE.md`; where none fits, the PR says why
- [ ] UI change: a `Screenshots:` link: the artifact link from the `PR screenshots` comment (390 WebKit + 1280 Chromium, captured by CI) (rules 23, 38). Skip for docs-only
- [ ] A changed screen: `Screen order: <parts in order>; said twice: <what, or none>; removed: <what, or none>`, or `n/a — <reason>` (docs/DESIGN.md «Screen order», `whole-screen-guard.sh`)
- [ ] Pictures CI did not take: `Own pictures: <what the CI pictures do not show>`
- [ ] A changed look: `Screens: phone: …; tablet: …; computer: …`, or `Screens: n/a — <why>` (`three-screens-guard.sh`)
- [ ] Anything a simulator cannot prove is listed under «סיכון שנותר» — never as a step for a person (MEH-3151)
- [ ] CHANGELOG.md updated (skip for docs-only PRs)
- [ ] HANDOFF.md updated with session summary
- [ ] Docs updated for changed surfaces:
  - `docs/DATA.md` if DB schema or endpoints changed
  - `docs/DESIGN.md` if UI/UX changed
  - `docs/ADMIN.md` if admin panel changed
  - `docs/SECURITY.md` if auth or permissions changed
  - `docs/SECURITY-CHECKLIST.md` — run the trap checklist if touching auth, rate limit, IDOR, or mutation endpoints
  - `docs/DEPLOYMENT.md` if env vars or infra changed
  - `docs/RELEASE_CHECKLIST.md` only if the change needs a real-device / third-party-console check (otherwise: an automated test)

## Database Checklist (skip only when truthfully not relevant)

Production broke on 2026-04-23 because two tickets added columns to
the `User` model without an Alembic revision. Railway container booted fine
but every `/auth/login` returned 500 "column does not exist".
Full post-mortem: [docs/INCIDENTS/2026-04-migrate-columns-drift.md](../docs/INCIDENTS/2026-04-migrate-columns-drift.md)
Alembic guide: [docs/MIGRATIONS.md](../docs/MIGRATIONS.md)

- [ ] PR does **not** touch `backend/app/models/*.py` — **OR** —
- [ ] An Alembic revision file exists for every new column / table in this PR
- [ ] `alembic upgrade head` tested against an **existing** DB locally
      (`create_all` in pytest builds fresh — it silently hides missing migrations)
- [ ] Any endpoint that queries the new column(s) was called by the session
      against a DB built with `alembic upgrade head` (not `create_all`)

## Central Component Checklist (skip if no central components touched)

Central components: `MapClient.jsx`, `ProducerDetailClient.jsx`, `main.py`, `auth.py`,
`routers/producers.py`, `routers/admin.py`, `routers/auth.py`.
Full list: `.claude/central-components.json`. Protocol: `docs/CENTRAL_COMPONENTS.md`.

- [ ] Read the full file before editing (not a partial read)
- [ ] `/adversarial-review` ran after editing (even if build was failing)
- [ ] Regression test added/updated for any logic change
- [ ] HANDOFF.md documents what changed and why

## 🔍 File preservation check (reviewer)

- [ ] Ran `git diff origin/staging...HEAD --stat` — file count matches task scope?
- [ ] For each changed file: reviewed full diff, no unexpected deletions?
- [ ] No silent removal of sections, comments, or imports that weren't explicitly mentioned in PR description?
- [ ] If any surprise change found → blocked merge, asked Claude Code to explain
